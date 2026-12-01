package org.karatala.shravanam.player;

import static org.junit.Assert.*;
import java.io.FileInputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;
import org.junit.Test;
import org.mozilla.javascript.Context;
import org.mozilla.javascript.Function;
import org.mozilla.javascript.ScriptableObject;

public final class DownloadPreviewRuntimeTest {
    @Test public void realRhinoReadsTheSameBoundedDownloadEstimatePolicy() throws Exception {
        Context runtime = Context.enter();
        try {
            runtime.setOptimizationLevel(-1); runtime.setLanguageVersion(Context.VERSION_ES6); runtime.setClassShutter(name -> false); ScriptableObject scope = runtime.initSafeStandardObjects(); ScriptableObject.putProperty(scope, "globalThis", scope);
            String path = System.getProperty("shravanam.previewRuntime", "src/main/res/raw/shravanam_transfers.js");
            try (InputStreamReader input = new InputStreamReader(new FileInputStream(path), StandardCharsets.UTF_8)) { runtime.evaluateReader(scope, input, "transfers", 1, null); }
            Function preview = (Function) ScriptableObject.getProperty(scope, "shravanamDownloadPreview");
            JSONObject templates = new JSONObject(Context.toString(preview.call(runtime, scope, scope, new Object[] {"{\"type\":\"templates\"}"}))); assertEquals(2, templates.getJSONArray("prints").length()); assertFalse(templates.toString().contains("http_headers"));
            JSONObject input = new JSONObject().put("url", "https://www.youtube.com/watch?v=dQw4w9WgXcQ").put("audioOnly", false).put("quality", 720).put("raw", "SHRAVANAM_PREVIEW:{\"ext\":\"mkv\"}\nSHRAVANAM_PREVIEW_FORMATS:[{\"height\":720,\"filesize\":1000},{\"abr\":128,\"filesize_approx\":200}]\n");
            JSONObject result = new JSONObject(Context.toString(preview.call(runtime, scope, scope, new Object[] {input.toString()}))); assertEquals(1200, result.getLong("bytes")); assertTrue(result.getBoolean("approximate")); assertEquals("MKV", result.getString("format")); assertEquals(720, result.getInt("height"));
            input.put("raw", "SHRAVANAM_PREVIEW:{}\n"); result = new JSONObject(Context.toString(preview.call(runtime, scope, scope, new Object[] {input.toString()}))); assertFalse(result.has("bytes")); assertFalse(result.has("format"));
        } finally { Context.exit(); }
    }
}
