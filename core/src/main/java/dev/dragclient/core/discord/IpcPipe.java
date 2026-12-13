package dev.dragclient.core.discord;

import java.io.Closeable;
import java.io.IOException;

/** A connected local Discord IPC pipe. */
interface IpcPipe extends Closeable {
    void write(byte[] bytes) throws IOException;

    void readFully(byte[] bytes) throws IOException;
}
