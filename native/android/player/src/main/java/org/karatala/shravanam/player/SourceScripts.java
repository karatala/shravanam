package org.karatala.shravanam.player;

import android.util.AtomicFile;
import com.getcapacitor.JSObject;
import java.io.File;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.FileOutputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import org.json.JSONArray;
import org.json.JSONObject;
import org.mozilla.javascript.Context;
import org.mozilla.javascript.Function;
import org.mozilla.javascript.ScriptableObject;

// Device-only storage and JavaScript runtime plumbing. Metadata and preload policy live in TS.
final class SourceScripts {
    private static SourceScripts instance;
    private final AtomicFile file;
    private final AtomicFile previous;
    private final ScriptableObject scope;
    private final Function policy;
    private JSONArray scripts = new JSONArray();
    private final android.content.Context context;

    static synchronized SourceScripts get(android.content.Context context) throws Exception {
        if (instance == null) instance = new SourceScripts(context.getApplicationContext());
        return instance;
    }

    SourceScripts(android.content.Context context) throws Exception {
        this.context = context;
        this.file = new AtomicFile(new File(context.getNoBackupFilesDir(), "source-scripts.json"));
        this.previous = new AtomicFile(new File(context.getNoBackupFilesDir(), "source-scripts.json.previous"));
        try (Context runtime = Context.enter(); InputStreamReader reader = new InputStreamReader(context.getResources().openRawResource(R.raw.shravanam_sleep), StandardCharsets.UTF_8)) {
            runtime.setOptimizationLevel(-1);
            runtime.setLanguageVersion(Context.VERSION_ES6);
            this.scope = runtime.initSafeStandardObjects();
            ScriptableObject.putProperty(this.scope, "globalThis", this.scope);
            runtime.evaluateReader(this.scope, reader, "site-policy.js", 1, null);
            this.policy = (Function) ScriptableObject.getProperty(this.scope, "shravanamSourceScriptPolicy");
        }
        if (this.file.getBaseFile().exists() || new File(this.file.getBaseFile().getPath() + ".bak").exists()) {
            JSONArray saved;
            try (InputStream input = this.file.openRead(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[8192]; int count;
                while ((count = input.read(buffer)) != -1) { if (output.size() + count > 8 * 1024 * 1024) throw new IllegalStateException("Site script store is too large"); output.write(buffer, 0, count); }
                saved = new JSONArray(output.toString(StandardCharsets.UTF_8.name()));
            }
            if (saved.length() > 32) throw new IllegalStateException("Too many saved scripts");
            for (int idx = 0; idx < saved.length(); idx++) {
                JSONObject entry = saved.getJSONObject(idx);
                JSONObject valid = this.parse(entry.getString("source"), entry.getString("name"));
                valid.put("enabled", entry.optBoolean("enabled", false));
                this.scripts.put(valid);
            }
        }
    }

    private String call(JSONObject request) {
        try (Context runtime = Context.enter()) {
            runtime.setOptimizationLevel(-1);
            runtime.setLanguageVersion(Context.VERSION_ES6);
            return Context.toString(this.policy.call(runtime, this.scope, this.scope, new Object[] { request.toString() }));
        }
    }

    private JSONObject parse(String source, String name) throws Exception {
        if (name.length() > 256) throw new IllegalArgumentException("Script filename is too long");
        JSONObject metadata = new JSONObject(this.call(new JSONObject().put("type", "parse").put("source", source).put("name", name)));
        byte[] hash = MessageDigest.getInstance("SHA-256").digest(metadata.getString("identity").getBytes(StandardCharsets.UTF_8));
        StringBuilder id = new StringBuilder();
        for (byte value : hash) id.append(String.format(java.util.Locale.ROOT, "%02x", value & 255));
        metadata.remove("identity");
        return metadata.put("id", id.toString());
    }

    private static void write(AtomicFile target, byte[] bytes) throws Exception {
        FileOutputStream output = null;
        try { output = target.startWrite(); output.write(bytes); target.finishWrite(output); }
        catch (Exception failure) { if (output != null) target.failWrite(output); throw failure; }
    }

    synchronized JSObject command(JSObject command) throws Exception {
        JSONObject selected = null;
        if (command != null) {
            String type = command.optString("type");
            String id = command.optString("id");
            if ("import-site-config".equals(type) || "remove-site-config".equals(type)) return this.siteConfigCommand(type, command);
            if (!id.isEmpty() && !id.matches("[a-f0-9]{64}")) throw new IllegalArgumentException("Invalid script selection");
            JSONArray next = new JSONArray(this.scripts.toString());
            if ("read-script".equals(type)) {
                for (int idx = 0; idx < next.length(); idx++) if (id.equals(next.getJSONObject(idx).getString("id"))) selected = next.getJSONObject(idx);
                if (selected == null) throw new IllegalArgumentException("Script is no longer available");
            } else {
                JSONObject incoming = "import-script".equals(type) ? this.parse(command.getString("source"), command.getString("name")) : null;
                if (incoming == null && !"toggle-script".equals(type)) throw new IllegalArgumentException("Unknown site script action");
                JSONArray merged = new JSONArray();
                boolean found = false;
                for (int idx = 0; idx < next.length(); idx++) {
                    JSONObject entry = next.getJSONObject(idx);
                    if (incoming != null && (entry.getString("id").equals(incoming.getString("id")) || entry.getString("id").equals(id))) continue;
                    if (incoming == null && entry.getString("id").equals(id)) { entry.put("enabled", command.getBoolean("enabled")); found = true; }
                    merged.put(entry);
                }
                if (incoming != null) merged.put(incoming);
                else if (!found) throw new IllegalArgumentException("Script is no longer available");
                byte[] bytes = merged.toString().getBytes(StandardCharsets.UTF_8);
                if (merged.length() > 32 || bytes.length > 8 * 1024 * 1024) throw new IllegalArgumentException("Keep up to 32 site scripts of 128 KiB each");
                write(this.previous, this.scripts.toString().getBytes(StandardCharsets.UTF_8));
                write(this.file, bytes);
                this.scripts = merged;
            }
        }
        JSONArray summaries = new JSONArray();
        for (int idx = 0; idx < this.scripts.length(); idx++) {
            JSONObject entry = this.scripts.getJSONObject(idx);
            summaries.put(new JSONObject().put("id", entry.getString("id")).put("name", entry.getString("name")).put("matches", entry.getJSONArray("matches")).put("enabled", entry.getBoolean("enabled")));
        }
        JSObject result = new JSObject().put("browser", new JSONObject().put("open", false).put("url", "").put("title", "")).put("scripts", summaries).put("siteConfigs", this.siteConfigSummaries()).put("downloads", new JSONArray());
        if (selected != null) result.put("script", new JSONObject().put("id", selected.getString("id")).put("name", selected.getString("name")).put("source", selected.getString("source")));
        return result;
    }

    /**
     * User site configs. The trusted interface validates them with shared TypeScript before import, and the packaged
     * runtime validates them again before every use. Native code only keeps the text and replaces entries by id.
     */
    private JSObject siteConfigCommand(String type, JSObject command) throws Exception {
        JSONArray saved = SiteConfigs.load(this.context), merged = new JSONArray();
        String id;
        String source = null;
        if ("import-site-config".equals(type)) {
            source = command.getString("source");
            if (source.length() > 64 * 1024) throw new IllegalArgumentException("Site config is larger than 64 KiB");
            id = new JSONObject(source).getString("id");
        } else id = command.getString("id");
        if (!id.matches("[a-z][a-z0-9-]{1,39}")) throw new IllegalArgumentException("Invalid site config id");
        boolean found = false;
        for (int idx = 0; idx < saved.length(); idx++) {
            String entry = saved.getString(idx);
            if (id.equals(SiteConfigs.id(entry))) { found = true; continue; }
            merged.put(entry);
        }
        if (source != null) merged.put(source);
        else if (!found) throw new IllegalArgumentException("Site config is no longer available");
        if (merged.length() > 32) throw new IllegalArgumentException("Keep up to 32 site configs");
        SiteConfigs.save(this.context, merged);
        return this.command(null);
    }
    private JSONArray siteConfigSummaries() throws Exception {
        JSONArray saved = SiteConfigs.load(this.context), summaries = new JSONArray();
        for (int idx = 0; idx < saved.length(); idx++) {
            try {
                JSONObject config = new JSONObject(saved.getString(idx));
                summaries.put(new JSONObject().put("id", config.getString("id")).put("name", config.optString("name", config.getString("id"))).put("hosts", config.optJSONArray("hosts") == null ? new JSONArray() : config.getJSONArray("hosts")).put("source", saved.getString(idx)));
            } catch (Exception failure) { /* Damaged entries are skipped; the packaged runtime ignores them as well. */ }
        }
        return summaries;
    }

    synchronized String preload() throws Exception { return new JSONObject(this.call(new JSONObject().put("type", "preload").put("scripts", this.scripts))).getString("source"); }
    synchronized java.util.Set<String> originRules() throws Exception {
        JSONArray values = new JSONObject(this.call(new JSONObject().put("type", "origins").put("scripts", this.scripts))).getJSONArray("origins");
        java.util.Set<String> origins = new java.util.HashSet<>();
        for (int idx = 0; idx < values.length(); idx++) origins.add(values.getString(idx));
        return origins;
    }
}
