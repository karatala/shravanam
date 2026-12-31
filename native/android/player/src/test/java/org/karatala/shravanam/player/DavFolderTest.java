package org.karatala.shravanam.player;

import static org.junit.Assert.*;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.TreeSet;
import okhttp3.Credentials;
import okhttp3.HttpUrl;
import okhttp3.Interceptor;
import okhttp3.OkHttpClient;
import okhttp3.Protocol;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;
import okio.Buffer;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 28)
public final class DavFolderTest {
    /** A WebDAV server in memory. No request leaves the test. */
    static final class Server implements Interceptor {
        final Map<String, byte[]> files = new TreeMap<>(); final TreeSet<String> folders = new TreeSet<>(Arrays.asList("/dav/")); final List<String> requests = new ArrayList<>(); private final Map<String, Integer> marks = new TreeMap<>();
        String password = "app password"; boolean offline; int cut = -1;
        private int version;
        DavFolder folder(String password) throws Exception { return new DavFolder(DavFolder.address("https://dav.test/dav/Shravanam"), "анна", password, "phone1", new OkHttpClient.Builder().addInterceptor(this).build()); }
        private static String parent(String path) { return path.substring(0, path.replaceFirst("/$", "").lastIndexOf('/') + 1); }
        private String entry(String path) throws IOException {
            byte[] file = this.files.get(path); String href = new HttpUrl.Builder().scheme("https").host("inside").encodedPath("/").build().newBuilder().addPathSegments(path.substring(1)).build().encodedPath().replace("&", "&amp;");
            return "<D:response><D:href>" + href + "</D:href><D:propstat><D:prop>" + (file == null ? "<D:resourcetype><D:collection/></D:resourcetype>" : "<D:resourcetype/><D:getcontentlength>" + file.length + "</D:getcontentlength><D:getlastmodified>Fri, 25 Dec 2026 10:00:00 GMT</D:getlastmodified><D:getetag>W/&quot;" + this.marks.get(path) + "&quot;</D:getetag>") + "</D:prop></D:propstat></D:response>";
        }
        private byte[] list(String path, boolean inside) throws IOException {
            StringBuilder text = new StringBuilder("<?xml version=\"1.0\"?><D:multistatus xmlns:D=\"DAV:\">").append(this.entry(path)); List<String> names = new ArrayList<>(this.files.keySet()); names.addAll(this.folders);
            if (inside) for (String name : names) if (!name.equals(path) && parent(name).equals(path)) text.append(this.entry(name));
            return text.append("</D:multistatus>").toString().getBytes(StandardCharsets.UTF_8);
        }
        @Override public synchronized Response intercept(Chain chain) throws IOException {
            if (this.offline) throw new IOException("offline");
            Request request = chain.request(); String path = "/" + String.join("/", request.url().pathSegments()), method = request.method(); this.requests.add(method + " " + path); int status; byte[] body = new byte[0];
            boolean present = this.files.containsKey(path) || this.folders.contains(path), placed = this.folders.contains(parent(path));
            if (!Credentials.basic("анна", this.password, StandardCharsets.UTF_8).equals(request.header("Authorization"))) status = 401;
            else if (method.equals("MKCOL")) { status = present ? 405 : placed ? 201 : 409; if (status == 201) this.folders.add(path); }
            else if (method.equals("PUT")) {
                Buffer buffer = new Buffer(); request.body().writeTo(buffer); byte[] data = buffer.readByteArray(); assertEquals(request.body().contentLength(), data.length); status = placed ? 201 : 409;
                if (placed) { this.files.put(path, this.cut < 0 ? data : Arrays.copyOf(data, this.cut)); this.marks.put(path, ++this.version); this.cut = -1; }
            } else if (!present) status = 404;
            else if (method.equals("PROPFIND")) { status = 207; body = this.list(path, "1".equals(request.header("Depth"))); }
            else if (method.equals("MOVE")) { String target = "/" + String.join("/", HttpUrl.get(request.header("Destination")).pathSegments()); this.files.put(target, this.files.remove(path)); this.marks.put(target, this.marks.get(path)); status = 201; }
            else if (method.equals("DELETE")) { this.files.remove(path); status = 204; }
            else { status = 200; body = this.files.get(path); }
            return new Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(status).message("").body(ResponseBody.create(body, null)).build();
        }
    }

    @Test public void filesAreWrittenReadListedAndRemoved() throws Exception {
        Server server = new Server(); DavFolder folder = server.folder(server.password); byte[] data = { 1, 2, 3 }, large = new byte[300000];
        assertThrows(DavFolder.Refused.class, folder::check); folder.connect(); folder.check();
        assertTrue(folder.list("sync").isEmpty()); assertNull(folder.open("sync", "none.db"));
        SharedFolder.Item item = folder.write("sync", "мой phone & 1.db", 3, output -> output.write(data)); assertEquals("\"1\"", item.fact());
        assertEquals(item.fact(), folder.list("sync").get("мой phone & 1.db").fact()); assertArrayEquals(data, LibraryPlugin.readBounded(folder.open("sync", "мой phone & 1.db"), 10));
        assertNotEquals(item.fact(), folder.write("sync", "мой phone & 1.db", 3, output -> output.write(data)).fact()); assertEquals(1, server.requests.stream().filter(request -> request.equals("MKCOL /dav/Shravanam/sync/")).count());
        folder.write("media", "yt-1.m4a", large.length, output -> output.write(large)); assertTrue(server.requests.contains("PUT /dav/Shravanam/media/yt-1.m4a.phone1.pending")); assertEquals(large.length, folder.list("media").get("yt-1.m4a").size);
        // An interrupted copy leaves no file with the final name.
        server.cut = 10; assertThrows(IOException.class, () -> folder.write("media", "yt-2.m4a", 3, output -> output.write(data)));
        assertThrows(IOException.class, () -> folder.write("media", "yt-3.m4a", 3, output -> { throw new Exception("The file changed"); }));
        assertEquals("[yt-1.m4a]", folder.list("media").keySet().toString()); assertEquals(2, server.files.size());
        folder.remove("media", "yt-1.m4a"); folder.remove("media", "yt-1.m4a"); assertTrue(folder.list("media").isEmpty());
    }

    @Test public void aWrongConnectionSaysWhatToChange() throws Exception {
        Server server = new Server();
        assertThrows(DavFolder.SignedOut.class, () -> server.folder(null).check()); assertTrue(server.requests.isEmpty());
        assertTrue(assertThrows(FolderKey.KeyException.class, () -> server.folder("wrong").connect()).getMessage().contains("did not accept the user name"));
        server.folders.clear(); assertTrue(assertThrows(FolderKey.KeyException.class, () -> server.folder(server.password).connect()).getMessage().contains("cannot be used"));
        server.offline = true; assertTrue(assertThrows(FolderKey.KeyException.class, () -> server.folder(server.password).connect()).getMessage().contains("Cannot connect to the server dav.test"));
        okhttp3.OkHttpClient untrusted = new okhttp3.OkHttpClient.Builder().addInterceptor(chain -> { throw new javax.net.ssl.SSLHandshakeException("Trust anchor for certification path not found."); }).build();
        assertTrue(assertThrows(FolderKey.KeyException.class, () -> new DavFolder(HttpUrl.get("https://dav.test/dav/"), "anna", "secret", "phone1", untrusted).connect()).getMessage().contains("certificate is not trusted"));
        for (String wrong : new String[] { "", "dav.test", "http://dav.test/", "https://dav.test/?a=1", "https://dav.test/#a" }) assertTrue(assertThrows(FolderKey.KeyException.class, () -> DavFolder.address(wrong)).getMessage().contains("for example https://"));
        assertFalse(assertThrows(FolderKey.KeyException.class, () -> DavFolder.address("https://anna:hidden@dav.test/")).getMessage().contains("hidden"));
    }

    @Test public void onlyFilesOfTheFolderAreListed() throws Exception {
        HttpUrl parent = HttpUrl.get("https://dav.test/My%20files/sync/"); String start = "<multistatus xmlns=\"DAV:\">", end = "</multistatus>";
        String file = "<response><href>http://inside:8080/My%20files/sync/home%2Dpc.db</href><propstat><prop><resourcetype></resourcetype><getcontentlength>5</getcontentlength><getlastmodified>Fri, 25 Dec 2026 10:00:00 GMT</getlastmodified></prop></propstat></response>";
        SharedFolder.Item item = DavFolder.listing(start + file + end, parent).get("home-pc.db"); assertEquals("5:1798192800000", item.fact());
        String others = file.replace("sync/home", "sync/deep/home") + file.replace("My%20files", "else") + "<response><href>/My%20files/sync/</href><propstat><prop><resourcetype><collection/></resourcetype></prop></propstat></response>"; assertTrue(DavFolder.listing(start + others + end, parent).isEmpty());
        assertThrows(IOException.class, () -> DavFolder.listing("<!DOCTYPE a>" + start + end, parent)); assertThrows(IOException.class, () -> DavFolder.listing("<html>login</html>", parent));
    }

    @Test public void aCoverGetsItsNameOnlyWhenItIsComplete() throws Exception {
        Server server = new Server(); DavFolder folder = server.folder(server.password); byte[] data = { 1, 2, 3 }; folder.connect();
        SharedFolder.Item item = folder.write("covers", "yt-1.png", 3, output -> output.write(data)); assertTrue(server.requests.contains("PUT /dav/Shravanam/covers/yt-1.png.phone1.pending")); assertEquals(item.fact(), folder.list("covers").get("yt-1.png").fact());
        server.cut = 1; assertThrows(IOException.class, () -> folder.write("covers", "yt-1.png", 3, output -> output.write(data))); assertArrayEquals(data, server.files.get("/dav/Shravanam/covers/yt-1.png"));
        folder.move("covers", "yt-1.png", "yt-2.png"); assertEquals("[yt-2.png]", folder.list("covers").keySet().toString());
    }

    @Test public void theSizeOfAnEncryptedCopyTellsItsContents() throws Exception {
        Server server = new Server(); DavFolder folder = server.folder(server.password); folder.connect(); byte[] key = new byte[32]; int chunk = FolderCrypto.MEDIA_CHUNK;
        for (int size : new int[] { 0, 1, chunk, chunk + 1, chunk * 2 }) { java.io.ByteArrayOutputStream output = new java.io.ByteArrayOutputStream(); FolderCrypto.encrypt(key, new java.io.ByteArrayInputStream(new byte[size]), output, "media", chunk); byte[] data = output.toByteArray(); folder.write("media", "a.mp3", data.length, target -> target.write(data)); assertEquals(size, FolderFiles.decryptedSize(folder, "media", "a.mp3", data.length)); }
    }
}
