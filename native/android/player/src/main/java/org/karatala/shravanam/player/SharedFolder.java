package org.karatala.shravanam.player;

import java.io.InputStream;
import java.io.OutputStream;
import java.util.Map;

/** The folder that the person chose, on the device or on a WebDAV server, with the subfolders `sync`, `covers`, `subs` and `media`. A sync application can change its files at any time. */
interface SharedFolder {
    /** Size and time of a file. `fact` changes when the file changes. */
    final class Item {
        final long size, time;
        /** The mark of the server for this content. Null: the size and the time tell about a change. */
        final String mark;
        Item(long size, long time) { this(size, time, null); }
        Item(long size, long time, String mark) { this.size = size; this.time = time; this.mark = mark; }
        String fact() { return this.mark == null ? this.size + ":" + this.time : this.mark; }
    }
    interface Content { void write(OutputStream output) throws Exception; }

    /** Another value means another folder. */
    String id();
    /** An error when the folder cannot be used now. */
    void check() throws Exception;
    /** Files of a subfolder by name. A subfolder that does not exist has no files. */
    Map<String, Item> list(String folder) throws Exception;
    /** Null when the file does not exist. */
    InputStream open(String folder, String name) throws Exception;
    /** Replaces the file after its new content is complete. The content can be asked for two times and has exactly `size` bytes. */
    Item write(String folder, String name, long size, Content content) throws Exception;
    /** Gives a complete file another name and replaces the file that has it. */
    Item move(String folder, String from, String to) throws Exception;
    void remove(String folder, String name) throws Exception;
}
