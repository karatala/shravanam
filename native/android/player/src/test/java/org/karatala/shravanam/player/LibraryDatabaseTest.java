package org.karatala.shravanam.player;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.io.File;
import java.nio.file.Files;
import java.util.Collections;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 28)
public final class LibraryDatabaseTest {
    private static final String DEVICE = "d" + new String(new char[32]).replace('\0', 'a'), COVER = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==";
    @Rule public final TemporaryFolder folders = new TemporaryFolder();

    static JSONObject settings() throws Exception { return new JSONObject().put("speed", 1.25).put("backward", 15).put("forward", 30); }
    private static JSONObject record(String id, String kind, JSONObject value) throws Exception { return new JSONObject().put("id", id).put("kind", kind).put("updatedAt", 1700000000000L).put("value", value); }
    static JSONObject library(int count) throws Exception {
        JSONArray records = new JSONArray(); JSONObject bindings = new JSONObject();
        for (int idx = 0; idx < count; idx++) {
            String code = String.format("%011d", idx), media = "m-" + idx, key = String.format("%064x", idx);
            records.put(record("s-" + idx, "source", new JSONObject().put("title", "Запись " + idx).put("url", "https://www.youtube.com/watch?v=" + code).put("sourceType", "video")));
            records.put(record(media, "media", new JSONObject().put("title", "Запись " + idx).put("mediaType", "video").put("file", JSONObject.NULL).put("sourceId", "s-" + idx)));
            records.put(record("p-" + idx, "progress", new JSONObject().put("mediaId", media).put("position", idx + 0.5).put("duration", 36000).put("completed", false)));
            for (int mark = 0; mark < 5; mark++) records.put(record("b-" + idx + "-" + mark, "bookmark", new JSONObject().put("mediaId", media).put("time", mark * 60).put("label", "Place " + mark)));
            records.put(record("i-" + idx, "image", new JSONObject().put("targetId", media).put("role", "cover").put("dataUrl", COVER)));
            bindings.put(key, new JSONObject().put("mediaId", media).put("progressId", "p-" + idx));
        }
        return new JSONObject().put("deviceId", DEVICE).put("library", new JSONObject().put("schemaVersion", 1).put("records", records)).put("previous", JSONObject.NULL).put("bindings", bindings).put("pending", JSONObject.NULL).put("omitted", new JSONObject());
    }
    private static JSONObject convert(LibraryDatabase database, int count) throws Exception { return database.call(new JSONObject().put("type", "convert").put("store", library(count).toString()).put("sleeps", new JSONObject()).put("tapeRates", new JSONObject()).put("settings", settings())); }
    private LibraryDatabase open(File folder) throws Exception { return new LibraryDatabase(RuntimeEnvironment.getApplication(), folder); }
    private static int count(String store, String kind) throws Exception { JSONArray records = new JSONObject(store).getJSONObject("library").getJSONArray("records"); int count = 0; for (int idx = 0; idx < records.length(); idx++) if (kind.equals(records.getJSONObject(idx).getString("kind"))) count++; return count; }

    @Test public void theLibraryIsInTheDatabaseAndOpensAgain() throws Exception {
        File folder = this.folders.newFolder(); JSONObject converted;
        try (LibraryDatabase database = this.open(folder)) { converted = convert(database, 3); assertEquals(0, converted.getInt("skipped")); }
        assertEquals(3, new File(folder, "covers").list().length);
        try (LibraryDatabase database = this.open(folder)) {
            String store = database.call(new JSONObject().put("type", "open").put("deviceId", DEVICE).put("saved", new JSONObject().put("state", converted.getString("state")).put("previous", converted.getString("previous"))).put("settings", settings())).getString("store");
            assertEquals(converted.getString("store"), store);
            assertEquals(3, count(store, "media")); assertEquals(15, count(store, "bookmark")); assertEquals(3, count(store, "image"));
        }
    }

    @Test public void aSnapshotGoesToAnotherDevice() throws Exception {
        File snapshot = this.folders.newFile("phone.db"), broken = this.folders.newFile("broken.db"); Files.write(broken.toPath(), new byte[] { 1, 2, 3 });
        try (LibraryDatabase phone = this.open(this.folders.newFolder()); LibraryDatabase other = this.open(this.folders.newFolder())) {
            convert(phone, 3); Files.write(snapshot.toPath(), phone.snapshot(settings()));
            other.call(new JSONObject().put("type", "open").put("deviceId", DEVICE).put("saved", JSONObject.NULL).put("settings", settings()));
            JSONObject result = other.merge(java.util.Arrays.asList("broken", "phone"), java.util.Arrays.asList(broken, snapshot), null, settings(), null);
            assertTrue(result.getBoolean("changed")); assertEquals("broken", result.getJSONArray("failed").getJSONObject(0).getString("device")); assertEquals(1, result.getJSONArray("failed").length());
            assertEquals(3, count(result.getString("store"), "media")); assertEquals(15, count(result.getString("store"), "bookmark"));
            assertFalse(other.merge(Collections.singletonList("phone"), Collections.singletonList(snapshot), null, settings(), null).getBoolean("changed"));
        }
    }

    @Test public void anArchiveIsAddedToTheTables() throws Exception {
        try (LibraryDatabase database = this.open(this.folders.newFolder())) {
            convert(database, 1); String archive = library(3).getJSONObject("library").toString();
            JSONObject request = new JSONObject().put("type", "import").put("library", archive).put("prefer", "saved").put("settings", settings());
            JSONObject checked = database.call(request.put("check", true)); assertTrue(checked.isNull("store")); assertTrue(checked.getInt("added") > 0);
            assertEquals(3, count(database.call(request.put("check", false)).getString("store"), "media"));
            assertTrue(database.call(request).isNull("store"));
        }
    }

    @Test public void aLargeLibraryIsSavedInUsableTime() throws Exception {
        int size = Integer.getInteger("shravanam.librarySize", 200);
        try (LibraryDatabase database = this.open(this.folders.newFolder())) {
            long start = System.nanoTime(); JSONObject store = new JSONObject(convert(database, size).getString("store")); long converted = System.nanoTime();
            store.getJSONObject("library").getJSONArray("records").getJSONObject(2).getJSONObject("value").put("title", "New title");
            database.call(new JSONObject().put("type", "save").put("store", store.toString()).put("settings", settings())); long saved = System.nanoTime();
            byte[] snapshot = database.snapshot(settings()); long end = System.nanoTime();
            database.call(new JSONObject().put("type", "open").put("deviceId", DEVICE).put("saved", JSONObject.NULL).put("settings", settings())); long opened = System.nanoTime();
            System.out.println("Library of " + size + ": convert " + (converted - start) / 1000000 + " ms, save " + (saved - converted) / 1000000 + " ms, open " + (opened - end) / 1000000 + " ms, snapshot " + (end - saved) / 1000000 + " ms, " + snapshot.length + " bytes");
            assertTrue(snapshot.length > 0);
        }
    }
}
