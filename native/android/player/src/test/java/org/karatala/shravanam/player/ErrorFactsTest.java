package org.karatala.shravanam.player;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import java.io.FileNotFoundException;
import java.io.IOException;
import org.json.JSONException;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.mozilla.javascript.WrappedException;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 28)
public final class ErrorFactsTest {
    @Test public void ownTextsStayAndTextsOfOtherCodeAreLeftOut() {
        Exception own = new Exception("Unknown value type", new JSONException("Value Private Book at deviceId of type java.lang.String cannot be converted"));
        String facts = ErrorFacts.describe(own);
        assertTrue(facts, facts.startsWith("java.lang.Exception: Unknown value type at player.ErrorFactsTest.ownTextsStayAndTextsOfOtherCodeAreLeftOut:"));
        assertTrue(facts.contains(" <- org.json.JSONException"));
        assertFalse(facts.contains("Private"));
        assertFalse(facts.contains("deviceId"));
        assertEquals("Unknown value type", ErrorFacts.ownMessage(own));
    }

    @Test public void pathsOfFilesAndTextsOfSubclassesNeverGoIntoTheFacts() {
        FileNotFoundException missing = new FileNotFoundException("/data/user/0/org.karatala.shravanam/no_backup/library/private-name.json");
        assertNull(ErrorFacts.ownMessage(missing));
        IOException inherited = new IOException(missing);
        assertNull(ErrorFacts.ownMessage(inherited));
        String facts = ErrorFacts.describe(inherited);
        assertFalse(facts, facts.contains("private-name"));
        assertTrue(facts, facts.startsWith("java.io.IOException at player.ErrorFactsTest."));
        assertTrue(facts, facts.contains(" <- java.io.FileNotFoundException"));
        assertNull(ErrorFacts.ownMessage(new Exception(new IllegalStateException("private-value"))));
        // An exception of another library has no text of this application, also when its type is plain.
        IOException foreign = new IOException("content://provider/tree/private-folder");
        foreign.setStackTrace(new StackTraceElement[] { new StackTraceElement("android.provider.DocumentsContract", "openDocument", "DocumentsContract.java", 10) });
        assertNull(ErrorFacts.ownMessage(foreign));
        assertFalse(ErrorFacts.describe(foreign).contains("private-folder"));
    }

    @Test public void sqliteCodesAndWrappedScriptCausesAreKeptWithoutTheirTexts() {
        RuntimeException sqlite = new android.database.sqlite.SQLiteConstraintException("UNIQUE constraint failed: records.private_title (code 2067 SQLITE_CONSTRAINT_UNIQUE[2067])");
        String facts = ErrorFacts.describe(new WrappedException(sqlite));
        assertTrue(facts, facts.contains("android.database.sqlite.SQLiteConstraintException [SQLite code 2067 SQLITE_CONSTRAINT_UNIQUE]"));
        assertFalse(facts.contains("private_title"));
    }

    @Test public void aLoopOfCausesEnds() {
        Exception first = new Exception("first"); Exception second = new Exception("second", first); first.initCause(second);
        assertEquals(1, ErrorFacts.describe(first).split(" <- ").length - 1);
    }
}
