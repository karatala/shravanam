package org.karatala.shravanam.player;

import java.io.InputStreamReader;
import java.net.IDN;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONObject;
import org.mozilla.javascript.BaseFunction;
import org.mozilla.javascript.Context;
import org.mozilla.javascript.ContextFactory;
import org.mozilla.javascript.Function;
import org.mozilla.javascript.Scriptable;
import org.mozilla.javascript.ScriptableObject;

// Only APK-bundled TS runs here. User scripts and downloaded code never enter this scope.
final class BackgroundRuntime {
    private long deadline;
    private final ContextFactory factory = new ContextFactory() {
        @Override protected Context makeContext() { Context runtime = super.makeContext(); runtime.setOptimizationLevel(-1); runtime.setLanguageVersion(Context.VERSION_ES6); runtime.setInstructionObserverThreshold(10000); runtime.setClassShutter(name -> false); return runtime; }
        @Override protected void observeInstructionCount(Context runtime, int count) { if (Thread.currentThread().isInterrupted() || android.os.SystemClock.elapsedRealtime() > BackgroundRuntime.this.deadline) throw new IllegalStateException("Background policy stopped: time limit"); }
    };
    private final ScriptableObject scope;
    private final BaseFunction host = primitives();
    private static final Pattern ADDRESS = Pattern.compile("([a-zA-Z][a-zA-Z0-9+.-]*)://(?:([^/?#]*)@)?([^/?#@:]+)(?::(\\d{1,5}))?(/[^?#]*)?(\\?[^#]*)?(#.*)?"), HOST = Pattern.compile("[a-z0-9._-]+");
    /**
     * The parts of an address that a browser gives in its URL class. java.net.URI is not used, because it refuses addresses that a browser accepts and the library can therefore contain:
     * with a space, a letter of another alphabet, a bracket, a single percent sign or a host with "_".
     */
    static JSONObject address(String value) throws org.json.JSONException {
        Matcher parts = ADDRESS.matcher(value.trim()); if (!parts.matches()) throw new IllegalArgumentException("Invalid URL");
        String login = parts.group(2) == null ? "" : parts.group(2), host = IDN.toASCII(parts.group(3)).toLowerCase(Locale.ROOT); int colon = login.indexOf(':');
        if (!HOST.matcher(host).matches()) throw new IllegalArgumentException("Invalid URL");
        return new JSONObject().put("protocol", parts.group(1).toLowerCase(Locale.ROOT) + ":").put("username", colon < 0 ? login : login.substring(0, colon)).put("password", colon < 0 ? "" : login.substring(colon + 1)).put("hostname", host).put("port", parts.group(4) == null ? "" : parts.group(4))
            .put("pathname", parts.group(5) == null ? "/" : encoded(parts.group(5))).put("search", parts.group(6) == null || parts.group(6).length() == 1 ? "" : encoded(parts.group(6))).put("hash", parts.group(7) == null || parts.group(7).length() == 1 ? "" : encoded(parts.group(7)));
    }
    private static String encoded(String part) {
        StringBuilder text = new StringBuilder();
        for (byte code : part.getBytes(StandardCharsets.UTF_8)) if (code <= 32 || code == 127) text.append(String.format(Locale.ROOT, "%%%02X", code & 255)); else text.append((char) code);
        return text.toString();
    }
    static BaseFunction primitives() { return new BaseFunction() {
        @Override public Object call(Context runtime, Scriptable scope, Scriptable self, Object[] arguments) {
            try {
                String operation = Context.toString(arguments[0]), value = Context.toString(arguments[1]);
                if ("sha256".equals(operation)) { byte[] hash = MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)); StringBuilder text = new StringBuilder(); for (byte part : hash) text.append(Character.forDigit((part >>> 4) & 15, 16)).append(Character.forDigit(part & 15, 16)); return text.toString(); }
                if ("url".equals(operation)) return address(value).toString();
                throw new IllegalArgumentException("Unknown host operation");
            } catch (Exception failure) { throw new IllegalArgumentException("Invalid background primitive", failure); }
        }
    }; }
    /** All packaged rules. */
    BackgroundRuntime(android.content.Context application) throws Exception { this(application, new int[] { R.raw.shravanam_background, R.raw.shravanam_transfers, R.raw.shravanam_feeds }); }
    static BackgroundRuntime transfers(android.content.Context application) throws Exception { return new BackgroundRuntime(application, new int[] { R.raw.shravanam_background, R.raw.shravanam_transfers }); }
    static BackgroundRuntime subscriptions(android.content.Context application) throws Exception { return new BackgroundRuntime(application, new int[] { R.raw.shravanam_background, R.raw.shravanam_feeds }); }
    /** The first script prepares the runtime, so every selection has it. */
    private BackgroundRuntime(android.content.Context application, int[] scripts) throws Exception {
        this.deadline = android.os.SystemClock.elapsedRealtime() + 30000;
        this.scope = this.factory.call(runtime -> {
            ScriptableObject scope = runtime.initSafeStandardObjects(); ScriptableObject.putProperty(scope, "globalThis", scope);
            for (int resource : scripts) {
                try (InputStreamReader reader = new InputStreamReader(application.getResources().openRawResource(resource), StandardCharsets.UTF_8)) { runtime.evaluateReader(scope, reader, "bundled-background.js", 1, null); }
                catch (Exception failure) { throw new IllegalStateException("Cannot load bundled background policy", failure); }
            }
            // Rhino has no structuredClone, URL and other common functions, so the rules add them before the first request.
            ((Function) ScriptableObject.getProperty(scope, "shravanamPrepareRuntime")).call(runtime, scope, scope, new Object[] { this.host });
            return scope;
        });
    }
    synchronized JSONObject policy(JSONObject input) throws Exception { return this.call("shravanamBackground", input, true); }
    synchronized JSONObject queue(JSONObject input) throws Exception { return this.call("shravanamTransferQueue", input, false); }
    synchronized JSONObject storage(JSONObject input) throws Exception { return this.call("shravanamExpiredStorage", input, false); }
    synchronized JSONObject downloadPreview(JSONObject input) throws Exception { return this.call("shravanamDownloadPreview", input, false); }
    // A subscription check reads, validates and writes the whole library in the interpreted runtime; on a large library this takes longer than the other policies.
    // It runs on a worker thread, never on the interface thread, so it gets a longer bound.
    synchronized JSONObject feeds(JSONObject input) throws Exception { return this.call("shravanamSourceFeeds", input, false, FEEDS_DEADLINE_MS); }
    synchronized JSONObject sitePolicy(JSONObject input) throws Exception { return this.call("shravanamSitePolicy", input, false); }
    synchronized boolean userCommand(JSONObject input) throws Exception { return this.call("shravanamTransferUserCommand", input, false).getBoolean("valid"); }
    static final long DEADLINE_MS = 30000, FEEDS_DEADLINE_MS = 180000;
    private JSONObject call(String name, JSONObject input, boolean primitives) throws Exception { return this.call(name, input, primitives, DEADLINE_MS); }
    private JSONObject call(String name, JSONObject input, boolean primitives, long deadlineMs) throws Exception {
        this.deadline = android.os.SystemClock.elapsedRealtime() + deadlineMs;
        String result;
        try { result = this.factory.call(runtime -> {
            Object target = ScriptableObject.getProperty(this.scope, name); if (!(target instanceof Function)) throw new IllegalStateException("Missing background policy");
            return Context.toString(((Function) target).call(runtime, this.scope, this.scope, primitives ? new Object[] { input.toString(), this.host } : new Object[] { input.toString() }));
        }); } catch (org.mozilla.javascript.JavaScriptException failure) {
            Object value = failure.getValue(); String code = value instanceof Scriptable ? Context.toString(ScriptableObject.getProperty((Scriptable) value, "code")) : "";
            if (java.util.Arrays.asList("format", "version", "size", "integrity", "reference", "identity", "changed").contains(code)) throw new IllegalArgumentException("Background data changed or failed validation. Review the current file or folder and retry", failure);
            throw failure;
        }
        if (result.length() > 104 * 1024 * 1024) throw new IllegalStateException("Background result is too large");
        return new JSONObject(result);
    }
}
