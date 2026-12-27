package org.karatala.shravanam.player;

import java.io.IOException;
import java.io.InputStream;
import java.net.Inet6Address;
import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.TimeUnit;
import okhttp3.Dns;
import okhttp3.HttpUrl;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;

/**
 * Network rules for a whisper.cpp model of a link of the person, the same as `src/model-url.ts` and `desktop/model-download.js`: only https, every
 * redirect checked again, no address of this device or the local network (also after DNS, so a public name cannot point inside), no cookies and no
 * tokens (OkHttp has no cookie jar here), at most 4 GB, and the first bytes must be a ggml model.
 */
final class ModelLink {
    static final String ADDRESS = "Paste an https link of a whisper.cpp model file (.bin), for example https://huggingface.co/ggerganov/whisper.cpp/blob/main/ggml-base.bin. / Вставьте https-ссылку на файл модели whisper.cpp (.bin), например https://huggingface.co/ggerganov/whisper.cpp/blob/main/ggml-base.bin.";
    static final String LOCAL = "This link points to this device or the local network. Use a public https link of the model file. / Эта ссылка ведёт на это устройство или в локальную сеть. Используйте открытую https-ссылку на файл модели.";
    static final String REDIRECT = "The server sent the download to an address that is not allowed (not https, or on the local network). Use another link. / Сервер перенаправил загрузку на запрещённый адрес (не https или в локальной сети). Используйте другую ссылку.";
    static final String LARGE = "This file is larger than 4 GB. Choose a smaller model file. / Этот файл больше 4 ГБ. Выберите файл модели меньше.";
    static final String HTML = "The link gives a web page, not a model file. On Hugging Face open the file and paste its link, or use Download on its page. / По ссылке открывается веб-страница, а не файл модели. На Hugging Face откройте файл и вставьте его ссылку или ссылку кнопки скачивания.";
    static final String GGUF = "This is a GGUF file of another program. whisper.cpp needs a ggml .bin model, for example ggml-base.bin. / Это файл GGUF другой программы. whisper.cpp нужна модель ggml .bin, например ggml-base.bin.";
    static final String ARCHIVE = "This is an archive. Unpack it and use the .bin model file inside, or paste the link of that file. / Это архив. Распакуйте его и используйте файл модели .bin внутри или вставьте ссылку на этот файл.";
    static final String FORMAT = "This file is not a whisper.cpp model. Use a ggml .bin model, for example ggml-base.bin. / Этот файл не модель whisper.cpp. Используйте модель ggml .bin, например ggml-base.bin.";
    static final String TRIAL = "whisper.cpp cannot open this model. Use a ggml .bin model of whisper.cpp, for example ggml-base.bin. / whisper.cpp не может открыть эту модель. Используйте модель ggml .bin для whisper.cpp, например ggml-base.bin.";
    static final String CHANGED = "The file at this link changed during the download. Press Download again to start from the beginning. / Файл по ссылке изменился во время загрузки. Нажмите «Скачать» снова, чтобы начать сначала.";
    static final String NONE = "No .bin model files at this link. Open the folder of the model and paste the link of one .bin file. / По этой ссылке нет файлов моделей .bin. Откройте папку модели и вставьте ссылку на один файл .bin.";

    /** Facts of the first answers: Hugging Face gives the size and SHA-256 of a large file with its redirect. */
    static final class Facts { long bytes = -1; String sha256 = ""; }

    private static final Dns PUBLIC = host -> {
        List<InetAddress> found = Dns.SYSTEM.lookup(host), allowed = new ArrayList<>();
        for (InetAddress address : found) if (!local(address)) allowed.add(address);
        if (allowed.isEmpty()) throw new UnknownHostException(LOCAL);
        return allowed;
    };
    static final OkHttpClient client = new OkHttpClient.Builder().connectTimeout(20, TimeUnit.SECONDS).readTimeout(30, TimeUnit.SECONDS).followRedirects(false).followSslRedirects(false).dns(PUBLIC).build();

    private ModelLink() {}

    static boolean local(InetAddress address) {
        if (address.isAnyLocalAddress() || address.isLoopbackAddress() || address.isLinkLocalAddress() || address.isSiteLocalAddress() || address.isMulticastAddress()) return true;
        byte[] bytes = address.getAddress();
        if (address instanceof Inet6Address) return (bytes[0] & 0xfe) == 0xfc;
        int first = bytes[0] & 0xff, second = bytes[1] & 0xff;
        return first == 0 || (first == 100 && second >= 64 && second < 128) || (first == 192 && second == 0 && (bytes[2] & 0xff) == 0) || (first == 198 && (second == 18 || second == 19)) || first >= 224;
    }
    /** The written host: no name without a dot, no local suffix, no local address written as numbers. */
    static boolean localHost(String host) {
        String name = host.toLowerCase(Locale.ROOT).replaceAll("\\.$", "");
        if (name.indexOf(':') >= 0 || name.matches("[0-9.]+")) { try { return local(InetAddress.getByName(name)); } catch (UnknownHostException failure) { return true; } }
        return name.indexOf('.') < 0 || name.matches(".*\\.(localhost|local|lan|internal|home\\.arpa)");
    }
    /** Checks one address of the chain; the first address and each redirect give their own message. */
    static HttpUrl check(String address, boolean redirect) throws IOException {
        HttpUrl url = address == null || address.length() > 2048 ? null : HttpUrl.parse(address);
        if (url == null || !url.isHttps() || !url.username().isEmpty() || !url.password().isEmpty() || url.port() != 443) throw new IOException(redirect ? REDIRECT : ADDRESS);
        if (localHost(url.host())) throw new IOException(redirect ? REDIRECT : LOCAL);
        return url;
    }
    /** GET with redirects followed by hand. The caller closes the answer. */
    static Response open(String address, String range, Facts facts) throws IOException {
        String current = address;
        for (int hop = 0; hop < 6; hop++) {
            HttpUrl url = check(current, hop > 0);
            Request.Builder request = new Request.Builder().url(url).header("Accept-Encoding", "identity");
            if (range != null) request.header("Range", range);
            Response response;
            try { response = client.newCall(request.build()).execute(); }
            catch (UnknownHostException failure) { throw new IOException(LOCAL.equals(failure.getMessage()) ? (hop > 0 ? REDIRECT : LOCAL) : ModelDownloader.NETWORK); }
            String etag = header(response, "X-Linked-Etag").replace("W/", "").replace("\"", "");
            if (facts.sha256.isEmpty() && etag.matches("[a-f0-9]{64}")) facts.sha256 = etag;
            if (response.isRedirect()) {
                long linked = number(header(response, "X-Linked-Size"));
                if (facts.bytes < 0 && linked > 0) facts.bytes = linked;
                String next = response.header("Location");
                response.close();
                HttpUrl resolved = next == null ? null : url.resolve(next);
                if (resolved == null) throw new IOException(REDIRECT);
                current = resolved.toString();
                continue;
            }
            if (facts.bytes < 0) {
                String total = header(response, "Content-Range").replaceAll("^.*/", "");
                long length = number(total.isEmpty() ? (range == null ? header(response, "Content-Length") : "") : total);
                if (length > 0) facts.bytes = length;
            }
            return response;
        }
        throw new IOException(REDIRECT);
    }
    /** Reads the first bytes of a link and checks the file type and size. */
    static Facts probe(String address) throws IOException {
        Facts facts = new Facts();
        try (Response response = open(address, "bytes=0-63", facts)) {
            if (response.code() == 404) throw new IOException(ADDRESS);
            if (response.code() != 200 && response.code() != 206) throw new IOException(ModelDownloader.NETWORK);
            byte[] head = new byte[64];
            int filled = 0, count;
            try (InputStream input = response.body().byteStream()) { while (filled < head.length && (count = input.read(head, filled, head.length - filled)) != -1) filled += count; }
            String problem = header(response, "Content-Type").contains("text/html") ? HTML : signature(head, filled);
            if (problem != null) throw new IOException(problem);
        }
        if (facts.bytes > Transcriber.MAX_MODEL_BYTES) throw new IOException(LARGE);
        return facts;
    }
    /** Reads a public file list (the Hugging Face API), at most 4 MiB. */
    static String list(String address) throws IOException {
        try (Response response = open(address, null, new Facts())) {
            if (response.code() == 404 || response.code() == 401) throw new IOException(NONE);
            if (!response.isSuccessful()) throw new IOException(ModelDownloader.NETWORK);
            byte[] buffer = new byte[1 << 16];
            java.io.ByteArrayOutputStream output = new java.io.ByteArrayOutputStream();
            try (InputStream input = response.body().byteStream()) { int count; while ((count = input.read(buffer)) != -1) { output.write(buffer, 0, count); if (output.size() > 4 * 1024 * 1024) throw new IOException(NONE); } }
            return output.toString("UTF-8");
        }
    }
    /** null for a whisper.cpp model ("ggml" in little-endian order), else the message for a web page, a GGUF file, an archive or another file. */
    static String signature(byte[] head, int count) {
        if (count < 4) return FORMAT;
        if (head[0] == 0x6c && head[1] == 0x6d && head[2] == 0x67 && head[3] == 0x67) return null;
        if (head[0] == 'G' && head[1] == 'G' && head[2] == 'U' && head[3] == 'F') return GGUF;
        if ((head[0] == 'P' && head[1] == 'K') || ((head[0] & 0xff) == 0x1f && (head[1] & 0xff) == 0x8b) || (head[0] == '7' && head[1] == 'z') || (head[0] == 'R' && head[1] == 'a' && head[2] == 'r')) return ARCHIVE;
        String start = new String(head, 0, count, java.nio.charset.StandardCharsets.ISO_8859_1).trim();
        return start.startsWith("<") || start.startsWith("{") ? HTML : FORMAT;
    }
    /** A file name that is safe in the models folder, the same as safeModelFile of `src/model-url.ts`. */
    static String safeFile(String name) {
        String base = (name == null ? "" : name).replaceAll("^.*[\\\\/]", "").replaceAll("(?i)\\.bin$", "").replaceAll("[^A-Za-z0-9._-]+", "-").replaceAll("^[.-]+|[.-]+$", "");
        if (base.length() > 96) base = base.substring(0, 96);
        return base.isEmpty() ? "" : base + ".bin";
    }
    private static String header(Response response, String name) { String value = response.header(name); return value == null ? "" : value.trim(); }
    private static long number(String value) { try { return value.isEmpty() ? -1 : Long.parseLong(value); } catch (NumberFormatException failure) { return -1; } }
}
