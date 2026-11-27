package org.karatala.shravanam.player;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.assertThrows;
import android.content.Context;
import com.getcapacitor.JSObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 28)
public final class SourceScriptsTest {
    private String source(String code) { return "// ==UserScript==\n// @name Cleanup\n// @namespace tests\n// @match https://*.youtube.com/*\n// @grant none\n// @run-at document-start\n// ==/UserScript==\n" + code; }
    private JSObject imported(String source) { return new JSObject().put("type", "import-script").put("name", "cleanup.user.js").put("source", source); }

    @Test public void preservesStableIdentityAndDisabledStateAcrossRestart() throws Exception {
        Context app = RuntimeEnvironment.getApplication();
        SourceScripts scripts = new SourceScripts(app);
        String id = scripts.command(this.imported(this.source("window.cleanup=true;"))).getJSONArray("scripts").getJSONObject(0).getString("id");
        scripts.command(this.imported(this.source("window.cleanup=2;")));
        assertEquals(1, scripts.command(null).getJSONArray("scripts").length());
        assertTrue(scripts.preload().contains("window.cleanup=2;"));
        assertTrue(scripts.originRules().contains("https://youtube.com"));
        assertEquals(2, scripts.originRules().size());
        scripts.command(new JSObject().put("type", "toggle-script").put("id", id).put("enabled", false));
        SourceScripts restored = new SourceScripts(app);
        assertEquals(id, restored.command(null).getJSONArray("scripts").getJSONObject(0).getString("id"));
        assertFalse(restored.command(null).getJSONArray("scripts").getJSONObject(0).getBoolean("enabled"));
        assertEquals("", restored.preload());
        assertTrue(restored.originRules().isEmpty());
        assertTrue(restored.command(new JSObject().put("type", "read-script").put("id", id)).getJSONObject("script").getString("source").contains("window.cleanup=2;"));
    }

    @Test public void rejectsPrivilegedAndOversizedScriptsBeforeReplacingSavedCode() throws Exception {
        SourceScripts scripts = new SourceScripts(RuntimeEnvironment.getApplication());
        scripts.command(this.imported(this.source("window.original=true;")));
        String before = scripts.command(null).toString();
        assertThrows(Exception.class, () -> scripts.command(this.imported(this.source("").replace("// ==/UserScript==", "// @require https://example.com/code.js\n// ==/UserScript=="))));
        assertThrows(Exception.class, () -> scripts.command(this.imported(this.source("").replace("// ==/UserScript==", "// @grant GM_xmlhttpRequest\n// ==/UserScript=="))));
        assertThrows(Exception.class, () -> scripts.command(this.imported(this.source("😀".repeat(40000)))));
        assertEquals(before, new SourceScripts(RuntimeEnvironment.getApplication()).command(null).toString());
    }
}
