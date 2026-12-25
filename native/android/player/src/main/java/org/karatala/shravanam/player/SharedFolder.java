package org.karatala.shravanam.player;

import java.io.InputStream;
import java.io.OutputStream;
import java.util.Map;

/** The folder that the person chose, with the subfolders `sync`, `covers`, `subs` and `media`. A sync application can change its files at any time. */
interface SharedFolder {
    /** Size and time of a file. `fact` changes when the file changes. */
    final class Item {
        final long size, time;
        Item(long size, long time) { this.size = size; this.time = time; }
        String fact() { return this.size + ":" + this.time; }
    }
    interface Content { void write(OutputStream output) throws Exception; }

    /** An error when the folder cannot be used now. */
    void check() throws Exception;
    /** Files of a subfolder by name. A subfolder that does not exist has no files. */
    Map<String, Item> list(String folder) throws Exception;
    /** Null when the file does not exist. */
    InputStream open(String folder, String name) throws Exception;
    /** Replaces the file after its new content is complete. The content can be asked for two times. */
    Item write(String folder, String name, Content content) throws Exception;
    void remove(String folder, String name) throws Exception;
}
