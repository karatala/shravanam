package org.karatala.shravanam.player;

import android.util.AtomicFile;
import android.util.Base64;
import androidx.sqlite.SQLiteConnection;
import androidx.sqlite.SQLiteStatement;
import androidx.sqlite.driver.bundled.BundledSQLiteDriver;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;
import org.mozilla.javascript.BaseFunction;
import org.mozilla.javascript.Context;
import org.mozilla.javascript.ContextFactory;
import org.mozilla.javascript.Function;
import org.mozilla.javascript.NativeArray;
import org.mozilla.javascript.Scriptable;
import org.mozilla.javascript.ScriptableObject;
import org.mozilla.javascript.Undefined;
import org.mozilla.javascript.typedarrays.NativeArrayBuffer;
import org.mozilla.javascript.typedarrays.NativeTypedArrayView;

/**
 * The library of this device: `shravanam.db`, `covers` and `subs` in one private folder. The rules for the tables are the bundled TypeScript of src/data/android-tables.ts;
 * this class gives it SQLite and files. Android 7 to 10 have an SQLite without upsert, and the system one has no certain FTS5, so the application has its own SQLite.
 */
final class LibraryDatabase implements AutoCloseable {
    private static final long DEADLINE_MS = 10 * 60 * 1000;
    /** A longer step goes to the diagnostics with its time (slowOperationMs in src/timing-log.ts). */
    private static final long SLOW_MS = 500;
    private long deadline;
    private final ContextFactory factory = new ContextFactory() {
        @Override protected Context makeContext() { Context runtime = super.makeContext(); runtime.setOptimizationLevel(-1); runtime.setLanguageVersion(Context.VERSION_ES6); runtime.setInstructionObserverThreshold(100000); runtime.setClassShutter(name -> false); return runtime; }
        @Override protected void observeInstructionCount(Context runtime, int count) { if (android.os.SystemClock.elapsedRealtime() > LibraryDatabase.this.deadline) throw new IllegalStateException("Library work stopped: time limit"); }
    };
    /** A connection keeps its prepared statements, because the same small queries run for each recording. */
    private static final class Connection {
        final SQLiteConnection database;
        final Map<String, SQLiteStatement> statements = new LinkedHashMap<>(64, 0.75f, true);
        Connection(File file) { this.database = new BundledSQLiteDriver().open(file.getAbsolutePath()); }
        SQLiteStatement prepare(String sql) {
            SQLiteStatement saved = this.statements.get(sql); if (saved != null) return saved;
            if (this.statements.size() >= 64) { String oldest = this.statements.keySet().iterator().next(); this.statements.remove(oldest).close(); }
            SQLiteStatement statement = this.database.prepare(sql); this.statements.put(sql, statement); return statement;
        }
        void exec(String sql) { for (String part : sql.split(";\\s*\\n")) if (!part.trim().isEmpty()) try (SQLiteStatement statement = this.database.prepare(part)) { while (statement.step()) { } } }
        void close() { for (SQLiteStatement statement : this.statements.values()) statement.close(); this.statements.clear(); this.database.close(); }
    }
    interface Task { Object run(Context runtime, Scriptable scope, Object[] arguments) throws Exception; }
    final File folder;
    private final ScriptableObject scope;
    private final ScriptableObject host;
    private final Connection library;
    private Connection other;
    private List<File> snapshots = new ArrayList<>();

    LibraryDatabase(android.content.Context application, File folder) throws Exception {
        this.folder = folder;
        for (String name : new String[] { "covers", "subs", "incoming-covers", "incoming-subs", "state" }) { File child = new File(folder, name); if (!child.isDirectory() && !child.mkdirs()) throw new IOException("Cannot create the library folder"); }
        this.deadline = android.os.SystemClock.elapsedRealtime() + DEADLINE_MS;
        this.scope = this.factory.call(runtime -> {
            ScriptableObject scope = runtime.initSafeStandardObjects(); ScriptableObject.putProperty(scope, "globalThis", scope);
            try (InputStreamReader reader = new InputStreamReader(application.getResources().openRawResource(R.raw.shravanam_library), StandardCharsets.UTF_8)) { runtime.evaluateReader(scope, reader, "bundled-library.js", 1, null); }
            catch (IOException failure) { throw new IllegalStateException("Cannot load the bundled library rules", failure); }
            return scope;
        });
        long took = android.os.SystemClock.elapsedRealtime() - (this.deadline - DEADLINE_MS); if (took >= SLOW_MS) PlaybackDiagnostics.record("library.slow", "rules: " + took + " ms");
        this.library = new Connection(new File(folder, "shravanam.db"));
        this.host = this.createHost();
    }

    // Each saved change is in the file when the answer returns.
    synchronized JSONObject call(JSONObject request) throws Exception {
        long started = android.os.SystemClock.elapsedRealtime(); this.deadline = started + DEADLINE_MS;
        try { return this.run(request); }
        finally { long took = android.os.SystemClock.elapsedRealtime() - started; if (took >= SLOW_MS) PlaybackDiagnostics.record("library.slow", request.optString("type") + ": " + took + " ms"); }
    }
    private JSONObject run(JSONObject request) throws Exception {
        String result = this.factory.call(runtime -> Context.toString(((Function) ScriptableObject.getProperty(this.scope, "shravanamLibrary")).call(runtime, this.scope, this.scope, new Object[] { request.toString(), this.host })));
        return new JSONObject(result);
    }
    /** The part of the library that goes to other devices. The plain copy stays in the private folder and is removed at once. */
    synchronized byte[] snapshot(JSONObject settings) throws Exception {
        File file = new File(this.folder, "snapshot.db"); LibraryFiles.remove(file);
        this.library.exec("ATTACH '" + file.getAbsolutePath().replace("'", "''") + "' AS snapshot");
        try { this.call(new JSONObject().put("type", "snapshot").put("settings", settings)); }
        finally { this.library.exec("DETACH snapshot"); }
        try { return LibraryFiles.read(file); } finally { LibraryFiles.remove(file); }
    }
    synchronized JSONObject merge(List<String> devices, List<File> files, String open, JSONObject settings, String revision) throws Exception {
        this.snapshots = files;
        try { return this.call(new JSONObject().put("type", "merge").put("devices", new JSONArray(devices)).put("open", open == null ? JSONObject.NULL : open).put("settings", settings).putOpt("revision", revision)); }
        finally { this.closeSnapshot(); this.snapshots = new ArrayList<>(); }
    }
    /** Joins a library file that the person opened, or with `replace` makes the library equal to it (`everywhere`: also for the other devices). `check` only counts. */
    synchronized JSONObject joinFile(File file, boolean revive, boolean check, boolean replace, boolean everywhere, String open, JSONObject settings, String revision) throws Exception {
        this.snapshots = new ArrayList<>(java.util.Collections.singletonList(file));
        try { return this.call(new JSONObject().put("type", "join-file").put("revive", revive).put("check", check).put("replace", replace).put("everywhere", everywhere).put("open", open == null ? JSONObject.NULL : open).put("settings", settings).putOpt("revision", revision)); }
        finally { this.closeSnapshot(); this.snapshots = new ArrayList<>(); }
    }    @Override public synchronized void close() { this.closeSnapshot(); this.library.close(); }
    private void closeSnapshot() { if (this.other != null) { this.other.close(); this.other = null; } }

    private ScriptableObject createHost() {
        return this.factory.call(runtime -> {
            ScriptableObject host = (ScriptableObject) runtime.newObject(this.scope), files = (ScriptableObject) runtime.newObject(this.scope);
            host.put("primitive", host, BackgroundRuntime.primitives());
            this.add(host, "exec", (current, scope, arguments) -> { this.connection(arguments[0]).exec(Context.toString(arguments[1])); return Undefined.instance; });
            this.add(host, "run", (current, scope, arguments) -> { this.query(current, scope, this.connection(arguments[0]), arguments, false); return Undefined.instance; });
            this.add(host, "all", (current, scope, arguments) -> this.query(current, scope, this.connection(arguments[0]), arguments, true));
            this.add(host, "encode", (current, scope, arguments) -> Base64.encodeToString(bytes(arguments[0]), Base64.NO_WRAP));
            this.add(host, "decode", (current, scope, arguments) -> array(current, scope, Base64.decode(Context.toString(arguments[0]), Base64.DEFAULT)));
            this.add(host, "openSnapshot", (current, scope, arguments) -> { this.closeSnapshot(); this.other = new Connection(this.snapshots.get((int) Context.toNumber(arguments[0]))); return Undefined.instance; });
            this.add(host, "closeSnapshot", (current, scope, arguments) -> { this.closeSnapshot(); return Undefined.instance; });
            this.add(files, "list", (current, scope, arguments) -> { String[] names = new File(this.folder, Context.toString(arguments[0])).list((parent, name) -> !name.endsWith(".new") && !name.endsWith(".bak")); if (names == null) throw new IOException("Cannot read the library folder"); java.util.Arrays.sort(names); return current.newArray(scope, java.util.Arrays.copyOf(names, names.length, Object[].class)); });
            this.add(files, "bytes", (current, scope, arguments) -> array(current, scope, LibraryFiles.read(this.file(arguments))));
            this.add(files, "text", (current, scope, arguments) -> new String(LibraryFiles.read(this.file(arguments)), StandardCharsets.UTF_8));
            this.add(files, "write", (current, scope, arguments) -> { LibraryFiles.write(this.file(arguments), arguments[2] instanceof CharSequence ? arguments[2].toString().getBytes(StandardCharsets.UTF_8) : bytes(arguments[2])); return Undefined.instance; });
            this.add(files, "remove", (current, scope, arguments) -> { LibraryFiles.remove(this.file(arguments)); return Undefined.instance; });
            this.add(host, "previous", (current, scope, arguments) -> { String text = LibraryFiles.readText(new File(this.folder, "state/previous.json")); return text == null ? "null" : text; });
            host.put("files", host, files);
            return host;
        });
    }
    private void add(ScriptableObject target, String name, Task task) {
        BaseFunction function = new BaseFunction() {
            @Override public Object call(Context runtime, Scriptable scope, Scriptable self, Object[] arguments) {
                try { return task.run(runtime, LibraryDatabase.this.scope, arguments); }
                catch (Exception failure) { throw Context.throwAsScriptRuntimeEx(failure); }
            }
        };
        function.setPrototype(ScriptableObject.getFunctionPrototype(this.scope)); function.setParentScope(this.scope);
        target.put(name, target, function);
    }
    private Connection connection(Object number) { if ((int) Context.toNumber(number) == 0) return this.library; if (this.other == null) throw new IllegalStateException("No snapshot is open"); return this.other; }
    private File file(Object[] arguments) {
        String folder = Context.toString(arguments[0]), name = Context.toString(arguments[1]);
        if (!java.util.Arrays.asList("covers", "subs", "incoming-covers", "incoming-subs").contains(folder) || !LibraryFiles.validName(name)) throw new IllegalArgumentException("Invalid library file");
        return new File(new File(this.folder, folder), name);
    }
    private Object query(Context runtime, Scriptable scope, Connection connection, Object[] arguments, boolean rows) {
        SQLiteStatement statement = connection.prepare(Context.toString(arguments[1]));
        try {
            NativeArray values = (NativeArray) arguments[2];
            for (int idx = 0; idx < values.getLength(); idx++) {
                Object value = values.get(idx, values);
                if (value == null) statement.bindNull(idx + 1);
                else if (value instanceof CharSequence) statement.bindText(idx + 1, value.toString());
                else if (value instanceof NativeTypedArrayView) statement.bindBlob(idx + 1, bytes(value));
                else if (value instanceof Number) { double number = ((Number) value).doubleValue(); if (number == Math.rint(number) && Math.abs(number) < 9e15) statement.bindLong(idx + 1, (long) number); else statement.bindDouble(idx + 1, number); }
                else throw new IllegalArgumentException("Invalid database value");
            }
            List<Object> result = new ArrayList<>(); int count = statement.getColumnCount(); String[] names = null;
            while (statement.step()) {
                if (!rows) continue;
                if (names == null) { names = new String[count]; for (int idx = 0; idx < count; idx++) names[idx] = statement.getColumnName(idx); }
                Scriptable row = runtime.newObject(scope);
                for (int idx = 0; idx < count; idx++) row.put(names[idx], row, this.value(runtime, scope, statement, idx));
                result.add(row);
            }
            return rows ? runtime.newArray(scope, result.toArray()) : Undefined.instance;
        } finally { statement.reset(); statement.clearBindings(); }
    }
    private Object value(Context runtime, Scriptable scope, SQLiteStatement statement, int column) {
        switch (statement.getColumnType(column)) {
            case 1: return (double) statement.getLong(column);
            case 2: return statement.getDouble(column);
            case 3: return statement.getText(column);
            case 4: return array(runtime, scope, statement.getBlob(column));
            default: return null;
        }
    }
    private static Object array(Context runtime, Scriptable scope, byte[] data) {
        NativeArrayBuffer buffer = (NativeArrayBuffer) runtime.newObject(scope, "ArrayBuffer", new Object[] { data.length });
        System.arraycopy(data, 0, buffer.getBuffer(), 0, data.length);
        return runtime.newObject(scope, "Uint8Array", new Object[] { buffer });
    }
    private static byte[] bytes(Object value) {
        NativeTypedArrayView<?> view = (NativeTypedArrayView<?>) value;
        return java.util.Arrays.copyOfRange(view.getBuffer().getBuffer(), view.getByteOffset(), view.getByteOffset() + view.getByteLength());
    }
}

/** Complete replacement of small private files. A file is always the old one or the new one. */
final class LibraryFiles {
    private LibraryFiles() { }
    static boolean validName(String name) { return !name.isEmpty() && name.length() <= 255 && !name.startsWith(".") && name.indexOf('/') < 0 && name.indexOf('\\') < 0 && name.indexOf('\0') < 0; }
    static byte[] read(File file) throws IOException { return new AtomicFile(file).readFully(); }
    static String readText(File file) throws IOException { return file.isFile() || new File(file.getPath() + ".bak").isFile() ? new String(read(file), StandardCharsets.UTF_8) : null; }
    static void write(File file, byte[] data) throws IOException {
        AtomicFile target = new AtomicFile(file); FileOutputStream output = target.startWrite();
        try { output.write(data); target.finishWrite(output); } catch (IOException failure) { target.failWrite(output); throw failure; }
    }
    static void remove(File file) { new AtomicFile(file).delete(); }
}
