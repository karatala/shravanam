package org.karatala.shravanam.player;

import java.io.InputStreamReader;
import java.io.Reader;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;
import org.mozilla.javascript.BaseFunction;
import org.mozilla.javascript.Context;
import org.mozilla.javascript.ContextFactory;
import org.mozilla.javascript.Function;
import org.mozilla.javascript.Scriptable;
import org.mozilla.javascript.ScriptableObject;

/** Only APK-bundled shared media policy. No Java access or downloaded scripts. */
final class MediaRuntime {
    interface Read { String read(long offset, int length) throws Exception; }
    private long deadline;
    private final ContextFactory factory = new ContextFactory() {
        @Override protected Context makeContext() { Context runtime = super.makeContext(); runtime.setOptimizationLevel(-1); runtime.setLanguageVersion(Context.VERSION_ES6); runtime.setInstructionObserverThreshold(10000); runtime.setClassShutter(name -> false); return runtime; }
        @Override protected void observeInstructionCount(Context runtime, int count) { if (Thread.currentThread().isInterrupted() || System.nanoTime() > MediaRuntime.this.deadline) throw new IllegalStateException("Media metadata stopped"); }
    };
    private final ScriptableObject scope;
    MediaRuntime(android.content.Context context) throws Exception { this(new InputStreamReader(context.getResources().openRawResource(R.raw.shravanam_media), StandardCharsets.UTF_8)); }
    MediaRuntime(Reader source) throws Exception {
        this.deadline = System.nanoTime() + 15_000_000_000L;
        try (Reader reader = source) { this.scope = this.factory.call(runtime -> { ScriptableObject scope = runtime.initSafeStandardObjects(); ScriptableObject.putProperty(scope, "globalThis", scope); try { runtime.evaluateReader(scope, reader, "bundled-media.js", 1, null); } catch (java.io.IOException failure) { throw new IllegalStateException(failure); } return scope; }); }
    }
    synchronized JSONObject call(JSONObject input) throws Exception { return this.call(input, null); }
    synchronized JSONObject call(JSONObject input, Read reader) throws Exception {
        if (Thread.currentThread().isInterrupted()) throw new IllegalStateException("Media metadata stopped");
        this.deadline = System.nanoTime() + 15_000_000_000L;
        BaseFunction host = new BaseFunction() {
            @Override public Object call(Context runtime, Scriptable scope, Scriptable self, Object[] arguments) {
                try { if (reader == null || arguments.length != 2) throw new IllegalArgumentException("Missing chapter reader"); double offset = Context.toNumber(arguments[0]), length = Context.toNumber(arguments[1]); if (offset < 0 || offset != Math.floor(offset) || offset > 9007199254740991.0 || length < 0 || length != Math.floor(length) || length > 4 * 1024 * 1024) throw new IllegalArgumentException("Invalid chapter range"); return reader.read((long) offset, (int) length); }
                catch (Exception failure) { throw new IllegalStateException("Cannot read chapter metadata", failure); }
            }
        };
        String result = this.factory.call(runtime -> { Object target = ScriptableObject.getProperty(this.scope, "shravanamMedia"); if (!(target instanceof Function)) throw new IllegalStateException("Missing media policy"); return Context.toString(((Function) target).call(runtime, this.scope, this.scope, new Object[] { input.toString(), host })); });
        if (result.length() > 4 * 1024 * 1024) throw new IllegalArgumentException("Media result too large"); return new JSONObject(result);
    }
}
