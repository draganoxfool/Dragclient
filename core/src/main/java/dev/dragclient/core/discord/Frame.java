package dev.dragclient.core.discord;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;

/** Discord IPC frames: little-endian opcode + little-endian UTF-8 payload length + payload. */
final class Frame {
    static final int HANDSHAKE = 0;
    static final int FRAME = 1;
    static final int CLOSE = 2;
    static final int PING = 3;
    static final int PONG = 4;

    static final int MAX_PAYLOAD = 1 << 20;

    private Frame() {}

    static byte[] encode(int opcode, String json) {
        byte[] payload = json.getBytes(StandardCharsets.UTF_8);
        ByteBuffer buffer = ByteBuffer.allocate(8 + payload.length).order(ByteOrder.LITTLE_ENDIAN);
        buffer.putInt(opcode);
        buffer.putInt(payload.length);
        buffer.put(payload);
        return buffer.array();
    }

    static Header header(byte[] bytes) {
        ByteBuffer buffer = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN);
        return new Header(buffer.getInt(), buffer.getInt());
    }

    static final class Header {
        final int opcode;
        final int length;

        Header(int opcode, int length) {
            this.opcode = opcode;
            this.length = length;
        }
    }
}
