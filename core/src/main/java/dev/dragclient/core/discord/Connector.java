package dev.dragclient.core.discord;

import java.io.IOException;

/** Opens one local Discord IPC endpoint. Overridable in tests. */
interface Connector {
    IpcPipe open(String override, int index) throws IOException;
}
