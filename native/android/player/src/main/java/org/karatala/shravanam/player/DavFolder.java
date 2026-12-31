package org.karatala.shravanam.player;

import java.io.IOException;
import java.io.InputStream;
import java.io.StringReader;
import java.nio.charset.StandardCharsets;
import java.text.ParseException;
import java.text.SimpleDateFormat;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TimeZone;
import java.util.concurrent.TimeUnit;
import okhttp3.Credentials;
import okhttp3.HttpUrl;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okio.BufferedSink;
import org.xmlpull.v1.XmlPullParser;

/** The library folder on a WebDAV server, with the same rules as src/webdav-folder.ts. */
final class DavFolder implements SharedFolder {
    /** The server needs its password. */
    static final class SignedOut extends IOException { SignedOut() { super("The WebDAV server needs its password"); } }
    static final class Refused extends IOException { final int status; Refused(int status) { super("The WebDAV server answered " + status); this.status = status; } }
    private static final String EXAMPLE = "https://cloud.example.com/remote.php/dav/files/anna/Shravanam/", LIBRARIES = "sync", PENDING = ".pending";
    private static final String QUESTION = "<?xml version=\"1.0\" encoding=\"utf-8\"?><d:propfind xmlns:d=\"DAV:\"><d:prop><d:resourcetype/><d:getcontentlength/><d:getlastmodified/><d:getetag/></d:prop></d:propfind>";
    private static final int LIST_LIMIT = 32 * 1024 * 1024;
    private static final OkHttpClient usual = new OkHttpClient.Builder().connectTimeout(30, TimeUnit.SECONDS).readTimeout(120, TimeUnit.SECONDS).writeTimeout(120, TimeUnit.SECONDS).followRedirects(false).followSslRedirects(false).build();
    final HttpUrl url;
    final String user;
    private final String password, device;
    private final OkHttpClient client;
    private final Set<String> created = new HashSet<>();

    /** Without a password each check says that the server needs it. `device` keeps the pending files of two devices apart. */
    DavFolder(HttpUrl url, String user, String password, String device) { this(url, user, password, device, usual); }
    DavFolder(HttpUrl url, String user, String password, String device, OkHttpClient client) { this.url = url; this.user = user; this.password = password; this.device = device; this.client = client; }

    /** The address of the folder with a slash at the end. */
    static HttpUrl address(String value) throws FolderKey.KeyException {
        HttpUrl url = HttpUrl.parse(value.trim());
        if (url == null || !url.isHttps() || !url.username().isEmpty() || !url.password().isEmpty() || url.query() != null || url.fragment() != null) { String shown = url != null && !url.password().isEmpty() ? url.host() : value; throw new FolderKey.KeyException("The WebDAV address \"" + shown + "\" is not correct. Type the HTTPS address of the folder without a password in it, for example " + EXAMPLE + " / Адрес WebDAV «" + shown + "» не подходит. Введите HTTPS-адрес папки без пароля внутри, например " + EXAMPLE); }
        return url.encodedPath().endsWith("/") ? url : url.newBuilder().addPathSegment("").build();
    }
    /** Checks the login and creates the folder on the server when it is missing. */
    void connect() throws FolderKey.KeyException {
        try { try { this.check(); } catch (Refused missing) { if (missing.status != 404) throw missing; this.done(this.request(this.url, "MKCOL", null)); } }
        catch (Exception failure) {
            PlaybackDiagnostics.record("exchange.server.connect", "Cannot connect to the WebDAV folder", failure);
            int status = failure instanceof Refused ? ((Refused) failure).status : 0;
            if (failure instanceof SignedOut || status == 403) throw new FolderKey.KeyException("The server did not accept the user name \"" + this.user + "\" or the password. Check both. Many servers need a separate application password: create it in the security settings of your account there. / Сервер не принял имя «" + this.user + "» или пароль. Проверьте их. Многим серверам нужен отдельный пароль приложения: создайте его там в настройках безопасности вашего аккаунта.");
            if (status != 0) throw new FolderKey.KeyException("The server answers, but the folder " + this.url + " cannot be used. Check the address in the WebDAV section of your server settings and create the parent folder, for example " + EXAMPLE + " / Сервер отвечает, но папку " + this.url + " использовать нельзя. Сверьте адрес с разделом WebDAV в настройках сервера и создайте родительскую папку, например " + EXAMPLE);
            if (failure instanceof javax.net.ssl.SSLHandshakeException || failure instanceof javax.net.ssl.SSLPeerUnverifiedException) throw new FolderKey.KeyException("The server " + this.url.host() + " answers, but its security certificate is not trusted, so the password was not sent. Put a valid certificate for " + this.url.host() + " on the server, for example a free one from Let's Encrypt, then try again. / Сервер " + this.url.host() + " отвечает, но его сертификат безопасности не доверенный, поэтому пароль не отправлен. Установите на сервере действующий сертификат для " + this.url.host() + ", например бесплатный от Let's Encrypt, и повторите.");
            throw new FolderKey.KeyException("Cannot connect to the server " + this.url.host() + ". Check the internet connection and the address, then try again. / Не удалось подключиться к серверу " + this.url.host() + ". Проверьте интернет и адрес, затем повторите.");
        }
    }

    private HttpUrl directory(String folder) { return this.url.newBuilder().addPathSegment(folder).addPathSegment("").build(); }
    private HttpUrl file(String folder, String name) { return this.url.newBuilder().addPathSegment(folder).addPathSegment(name).build(); }
    private Request.Builder request(HttpUrl target, String method, RequestBody body) { return new Request.Builder().url(target).method(method, body).header("Authorization", Credentials.basic(this.user, this.password, StandardCharsets.UTF_8)); }
    private Response send(Request.Builder request) throws IOException {
        Response response = this.client.newCall(request.build()).execute();
        if (response.code() == 401) { response.close(); throw new SignedOut(); }
        return response;
    }
    private void done(Request.Builder request, Integer... allowed) throws IOException { try (Response response = this.send(request)) { if (!response.isSuccessful() && !java.util.Arrays.asList(allowed).contains(response.code())) throw new Refused(response.code()); } }

    /** Files directly in `parent`. Null: the server has no such place. */
    private Map<String, Item> properties(HttpUrl target, HttpUrl parent, boolean inside) throws Exception {
        try (Response response = this.send(this.request(target, "PROPFIND", RequestBody.create(QUESTION.getBytes(StandardCharsets.UTF_8), MediaType.get("application/xml"))).header("Depth", inside ? "1" : "0"))) {
            if (response.code() == 404) return null;
            if (response.code() != 207 || response.body() == null) throw new Refused(response.code());
            return listing(new String(LibraryPlugin.readBounded(response.body().byteStream(), LIST_LIMIT), StandardCharsets.UTF_8), parent);
        }
    }
    /** The address of a file is never used for a request, only its name. */
    static Map<String, Item> listing(String xml, HttpUrl parent) throws Exception {
        if (xml.contains("<!DOCTYPE") || xml.contains("<!ENTITY")) throw new IOException("The server did not send a WebDAV list");
        Map<String, Item> result = new LinkedHashMap<>(); XmlPullParser parser = android.util.Xml.newPullParser(); parser.setFeature(XmlPullParser.FEATURE_PROCESS_NAMESPACES, true); parser.setInput(new StringReader(xml));
        String name = null, tag = null; long size = 0, time = 0; boolean collection = false, list = false; StringBuilder text = new StringBuilder();
        SimpleDateFormat dates = new SimpleDateFormat("EEE, dd MMM yyyy HH:mm:ss zzz", Locale.US); dates.setTimeZone(TimeZone.getTimeZone("GMT"));
        for (int event = parser.getEventType(); event != XmlPullParser.END_DOCUMENT; event = parser.next()) {
            if (event == XmlPullParser.TEXT) { text.append(parser.getText()); continue; }
            if (event != XmlPullParser.START_TAG && event != XmlPullParser.END_TAG) continue;
            String element = parser.getName(), value = text.toString().trim(); text.setLength(0);
            if (event == XmlPullParser.START_TAG) { list |= element.equals("multistatus"); if (element.equals("response")) { name = tag = null; size = time = 0; collection = false; } else if (element.equals("collection")) collection = true; continue; }
            switch (element) {
                case "href": name = child(value, parent); break;
                case "getcontentlength": if (value.matches("\\d{1,18}")) size = Long.parseLong(value); break;
                case "getlastmodified": try { time = dates.parse(value).getTime(); } catch (ParseException unknown) { /* A file without a time has its size and mark. */ } break;
                // Some servers mark a new file as "weak" for a second. The value after the mark does not change.
                case "getetag": tag = value.replaceFirst("^[Ww]/", ""); break;
                case "response": if (name != null && !collection) result.put(name, new Item(size, time, tag == null || tag.isEmpty() ? null : tag)); break;
                default: break;
            }
        }
        if (!list) throw new IOException("The server did not send a WebDAV list");
        return result;
    }
    /** The name of a file directly in `parent`, or null. */
    private static String child(String address, HttpUrl parent) {
        HttpUrl url = parent.resolve(address); if (url == null || url.pathSize() != parent.pathSize()) return null;
        int last = url.pathSize() - 1; if (!url.pathSegments().subList(0, last).equals(parent.pathSegments().subList(0, last))) return null;
        String name = url.pathSegments().get(last); return name.isEmpty() || name.contains("/") ? null : name;
    }

    @Override public String id() { return "webdav:" + this.url; }
    @Override public void check() throws Exception { this.created.clear(); if (this.password == null) throw new SignedOut(); if (this.properties(this.url, this.url, false) == null) throw new Refused(404); }
    @Override public Map<String, Item> list(String folder) throws Exception { HttpUrl target = this.directory(folder); Map<String, Item> result = this.properties(target, target, true); if (result == null) return new LinkedHashMap<>(); result.keySet().removeIf(name -> name.endsWith(PENDING)); return result; }
    @Override public InputStream open(String folder, String name) throws Exception {
        Response response = this.send(this.request(this.file(folder, name), "GET", null));
        if (response.isSuccessful() && response.body() != null) return response.body().byteStream();
        response.close(); if (response.code() == 404) return null; throw new Refused(response.code());
    }
    @Override public Item write(String folder, String name, long size, Content content) throws Exception {
        if (!this.created.contains(folder)) { this.done(this.request(this.directory(folder), "MKCOL", null), 405); this.created.add(folder); }
        // A library is checked when it is read. Another incomplete file must not get the final name.
        boolean careful = !folder.equals(LIBRARIES); String saved = careful ? name + "." + this.device + PENDING : name; HttpUrl target = this.file(folder, saved);
        RequestBody body = new RequestBody() {
            @Override public MediaType contentType() { return MediaType.get("application/octet-stream"); }
            @Override public long contentLength() { return size; }
            @Override public void writeTo(BufferedSink sink) throws IOException { try { content.write(sink.outputStream()); } catch (IOException | RuntimeException failure) { throw failure; } catch (Exception failure) { throw new IOException(failure); } }
        };
        try {
            this.done(this.request(target, "PUT", body));
            Map<String, Item> found = this.properties(target, this.directory(folder), false); Item item = found == null ? null : found.get(saved);
            if (item == null || item.size != size) throw new IOException("The file on the server is not complete");
            return careful ? this.move(folder, saved, name) : item;
        } catch (Exception failure) { if (careful) try { this.remove(folder, saved); } catch (Exception offline) { failure.addSuppressed(offline); } throw failure; }
    }
    @Override public Item move(String folder, String from, String to) throws Exception {
        this.done(this.request(this.file(folder, from), "MOVE", null).header("Destination", this.file(folder, to).toString()).header("Overwrite", "T"));
        Map<String, Item> found = this.properties(this.file(folder, to), this.directory(folder), false); Item item = found == null ? null : found.get(to);
        if (item == null) throw new IOException("The server did not keep the file");
        return item;
    }
    @Override public void remove(String folder, String name) throws Exception { this.done(this.request(this.file(folder, name), "DELETE", null), 404); }
}
