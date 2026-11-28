package org.karatala.shravanam.player;

import static org.junit.Assert.*;
import java.io.InputStreamReader;
import java.io.FileInputStream;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

public final class MediaRuntimeTest {
    private MediaRuntime runtime() throws Exception { return new MediaRuntime(new InputStreamReader(new FileInputStream(System.getProperty("shravanam.mediaRuntime", "src/main/res/raw/shravanam_media.js")), StandardCharsets.UTF_8)); }
    private JSONObject text(String id, String language, String words, String edited) throws Exception {
        return new JSONObject().put("id", id).put("kind", "text").put("value", new JSONObject().put("targetId", "movie").put("language", language).put("role", "subtitle").put("original", words).put("edited", edited == null ? JSONObject.NULL : edited).put("cues", new JSONArray().put(new JSONObject().put("start", 1).put("end", 3).put("text", words))));
    }
    private JSONObject library() throws Exception { return new JSONObject().put("schemaVersion", 1).put("records", new JSONArray().put(new JSONObject().put("id", "movie").put("kind", "media").put("value", new JSONObject().put("sourceId", JSONObject.NULL))).put(this.text("english", "en", "Old", null)).put(this.text("russian", "ru", "Старое", "WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nПравка\n"))); }
    @Test public void bundledRhinoShowsEditedLanguageAndClearsOffGapAndBackwardSeek() throws Exception {
        MediaRuntime runtime = this.runtime(); JSONObject result = runtime.call(new JSONObject().put("type", "tracks").put("library", this.library()).put("mediaId", "movie").put("languages", new JSONArray().put("ru-RU").put("en")));
        assertEquals("russian", result.getString("selected")); assertEquals(2, result.getJSONArray("tracks").length());
        assertEquals("Правка", runtime.call(new JSONObject().put("type", "cue").put("seconds", 2)).getString("text"));
        assertEquals("", runtime.call(new JSONObject().put("type", "cue").put("seconds", 3)).getString("text"));
        assertEquals("Правка", runtime.call(new JSONObject().put("type", "cue").put("seconds", 1)).getString("text"));
        runtime.call(new JSONObject().put("type", "select").put("id", "off")); assertEquals("", runtime.call(new JSONObject().put("type", "cue").put("seconds", 2)).getString("text"));
    }
    private byte[] fixture() {
        // One ID3v2.3 CHAP frame, start 1s/end 5s with no title sub-frame.
        byte[] value = new byte[10 + 10 + 18 + 10]; value[0] = 'I'; value[1] = 'D'; value[2] = '3'; value[3] = 3; value[9] = 28;
        value[10] = 'C'; value[11] = 'H'; value[12] = 'A'; value[13] = 'P'; value[17] = 18; value[20] = 'a'; value[21] = 0; value[24] = 3; value[25] = (byte) 232; value[28] = 19; value[29] = (byte) 136; return value;
    }
    @Test public void bundledRhinoParsesMetadataThroughBoundedBinaryHost() throws Exception {
        byte[] source = this.fixture(); int[] bytes = {0};
        JSONObject result = this.runtime().call(new JSONObject().put("type", "chapters").put("size", source.length), (offset, length) -> { assertTrue(offset >= 0 && offset + length <= source.length); bytes[0] += length; return Base64.getEncoder().encodeToString(java.util.Arrays.copyOfRange(source, (int) offset, (int) offset + length)); });
        assertEquals(1, result.getJSONArray("chapters").length()); JSONObject chapter = result.getJSONArray("chapters").getJSONObject(0); assertEquals(1, chapter.getDouble("start"), 0); assertEquals(5, chapter.getDouble("end"), 0); assertTrue(bytes[0] < 100);
    }
    @Test public void hostFailureAndCancellationNeverReturnPartialChapters() throws Exception {
        MediaRuntime runtime = this.runtime();
        try { runtime.call(new JSONObject().put("type", "chapters").put("size", 100), (offset, length) -> { throw new java.io.IOException("revoked grant"); }); fail("Expected failed host read"); } catch (Exception expected) { assertTrue(expected.toString().contains("chapter")); }
        try { Thread.currentThread().interrupt(); runtime.call(new JSONObject().put("type", "cue").put("seconds", 1)); fail("Expected cancellation"); } catch (IllegalStateException expected) { assertTrue(expected.getMessage().contains("stopped")); } finally { Thread.interrupted(); }
    }
}
