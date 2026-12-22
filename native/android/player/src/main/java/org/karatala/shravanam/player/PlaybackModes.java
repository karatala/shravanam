package org.karatala.shravanam.player;

import java.io.InputStreamReader;
import java.io.Reader;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;
import org.mozilla.javascript.Context;
import org.mozilla.javascript.Function;
import org.mozilla.javascript.ScriptableObject;

/** Packaged src/playback-modes.ts and src/notification-buttons.ts rules for the playback service. Use it on one thread. */
final class PlaybackModes {
    private final ScriptableObject scope;
    private final Function policy;

    PlaybackModes(android.content.Context context) throws Exception { this(new InputStreamReader(context.getResources().openRawResource(R.raw.shravanam_playback_modes), StandardCharsets.UTF_8)); }

    PlaybackModes(Reader source) throws Exception {
        Context runtime = PlaybackModes.enter();
        try (Reader reader = source) {
            this.scope = runtime.initSafeStandardObjects();
            ScriptableObject.putProperty(this.scope, "globalThis", this.scope);
            runtime.evaluateReader(this.scope, reader, "bundled-playback-modes.js", 1, null);
            this.policy = (Function) ScriptableObject.getProperty(this.scope, "shravanamPlaybackModes");
        } finally { Context.exit(); }
    }

    private static Context enter() {
        Context runtime = Context.enter();
        runtime.setOptimizationLevel(-1);
        runtime.setLanguageVersion(Context.VERSION_ES6);
        return runtime;
    }

    /** Returns a JSON value: a string, JSONObject, JSONArray or JSONObject.NULL. */
    Object call(JSONObject request) throws Exception {
        Context runtime = PlaybackModes.enter();
        try { return new JSONObject(Context.toString(this.policy.call(runtime, this.scope, this.scope, new Object[] { request.toString() }))).get("value"); }
        finally { Context.exit(); }
    }
}
