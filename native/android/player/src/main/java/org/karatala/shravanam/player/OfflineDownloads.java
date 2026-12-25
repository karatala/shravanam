package org.karatala.shravanam.player;

import android.content.Context;
import android.util.AtomicFile;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

// One process owns the index. It contains canonical sources and relative names, never stream URLs.
final class OfflineDownloads {
    private static OfflineDownloads instance;
    private final File root;
    private final AtomicFile index;
    private final LinkedHashMap<String, Job> jobs = new LinkedHashMap<>();
    /** Audio that the application saved by itself while it played. It is a cache: old files are deleted without a question, until the person asks for the download. */
    private final java.util.LinkedHashSet<String> cached = new java.util.LinkedHashSet<>();
    private String active = "";
    private boolean autoAudio;

    static final class Copy {
        final String id;
        final String sourceId;
        final String url;
        final String title;
        final File file;
        final boolean video;
        final boolean site;
        Copy(Job job, File file) { this.id = job.id; this.sourceId = job.source.id; this.url = job.source.url; this.title = job.title; this.file = file; this.video = !job.audioOnly; this.site = job.source.site; }
    }

    /** A canonical YouTube or site recording address. key is the YouTube video ID or "site-" with 24 hex digits of the site ID. */
    static final class Source {
        final String id, url, key;
        final boolean site;
        private Source(String id, String url, String key, boolean site) { this.id = id; this.url = url; this.key = key; this.site = site; }
        static Source of(String url) {
            if (SiteMedia.storedUrl(url)) {
                try { String id = SiteMedia.id(url); return new Source(id, url, "site-" + id.substring(0, 24), true); }
                catch (Exception failure) { throw new IllegalArgumentException("Invalid site link", failure); }
            }
            YouTubeSource source = YouTubeSource.parse(url);
            return new Source(source.id, source.url, source.videoId, false);
        }
        String downloadId(boolean audioOnly, int quality) { return this.key + (audioOnly ? "-audio" : "-video-" + quality); }
    }
    static final String ID_PATTERN = "([A-Za-z0-9_-]{11}|site-[a-f0-9]{24})-(audio|video-(480|720|1080))";

    static final class Job {
        final String id;
        final Source source;
        final boolean audioOnly;
        final int quality;
        String title;
        String status = "interrupted";
        String error = "";
        String filename = "";
        long bytes;
        int height;
        double audioBitrateKbps;
        double duration;
        long total;
        long eta;
        double speed;
        int percent;
        int part;
        String format = "";
        long reused;
        boolean favorite;
        /** Milliseconds: the last use, and the time in Trash or 0. */
        long used, trashedAt;
        Job(Source source, boolean audioOnly, int quality) {
            if (source.site && !audioOnly) throw new IllegalArgumentException("Site recordings download as one file. Choose Audio.");
            this.source = source;
            this.audioOnly = audioOnly;
            this.quality = audioOnly ? 0 : DownloadProtocol.quality(quality);
            this.id = source.downloadId(audioOnly, this.quality);
            this.title = source.site ? android.net.Uri.parse(source.url).getHost() : source.key;
        }
        JSObject snapshot() {
            return new JSObject().put("id", this.id).put("sourceId", this.source.id).put("url", this.source.url).put("title", this.title).put("audioOnly", this.audioOnly).put("quality", this.quality)
                .put("status", this.status).put("error", this.error).put("percent", this.percent).put("downloaded", this.bytes).put("bytes", this.bytes).put("height", this.height).put("audioBitrateKbps", this.audioBitrateKbps).put("duration", this.duration).put("total", this.total).put("speed", this.speed).put("eta", this.eta).put("part", this.part).put("favorite", this.favorite);
        }
    }

    static synchronized OfflineDownloads get(Context context) throws IOException {
        if (instance == null) {
            try (java.io.BufferedReader reader = new java.io.BufferedReader(new java.io.InputStreamReader(context.getResources().openRawResource(R.raw.shravanam_download_policy), StandardCharsets.UTF_8))) {
                boolean autoAudio = new JSONObject(reader.readLine()).getBoolean("autoAudio");
                instance = new OfflineDownloads(new File(context.getApplicationContext().getNoBackupFilesDir(), "youtube-downloads"), autoAudio);
            } catch (org.json.JSONException failure) { throw new IOException("Cannot read download defaults", failure); }
        }
        return instance;
    }

    OfflineDownloads(File root) throws IOException { this(root, true); }

    OfflineDownloads(File root, boolean autoAudio) throws IOException {
        this.root = root.getCanonicalFile();
        this.autoAudio = autoAudio;
        if (!this.root.isDirectory() && !this.root.mkdirs()) throw new IOException("Cannot create offline storage");
        this.index = new AtomicFile(new File(this.root, "index.json"));
        try {
            byte[] data = this.index.readFully();
            if (data.length > 2 * 1024 * 1024) throw new IOException("Download index is too large");
            JSONObject saved = new JSONObject(new String(data, StandardCharsets.UTF_8));
            if (saved.getInt("version") != 1) throw new IOException("Unsupported download index");
            this.autoAudio = saved.optBoolean("autoAudio", autoAudio);
            JSONArray entries = saved.getJSONArray("items"), cached = saved.optJSONArray("cached");
            for (int idx = 0; cached != null && idx < cached.length(); idx++) this.cached.add(cached.getString(idx));
            for (int idx = 0; idx < entries.length(); idx++) {
                JSONObject value = entries.getJSONObject(idx);
                Job job = new Job(Source.of(value.getString("url")), value.getBoolean("audioOnly"), value.getInt("quality"));
                if (!job.id.equals(value.getString("id"))) throw new IOException("Invalid download identity");
                job.title = value.getString("title");
                job.filename = value.getString("filename");
                job.bytes = Math.max(0, value.optLong("bytes"));
                job.height = value.optInt("height", 0);
                job.audioBitrateKbps = value.optDouble("audioBitrateKbps", 0);
                job.duration = value.optDouble("duration", 0);
                if (!Double.isFinite(job.duration) || job.duration < 0 || job.duration > DownloadProtocol.MAX_DURATION) job.duration = 0;
                if (job.height < 0 || job.height > 16384 || !Double.isFinite(job.audioBitrateKbps) || job.audioBitrateKbps < 0 || job.audioBitrateKbps > 100000) throw new IOException("Invalid download format facts");
                job.favorite = value.optBoolean("favorite", false);
                job.used = Math.max(0, value.optLong("used")); job.trashedAt = Math.max(0, value.optLong("trashedAt"));
                job.status = value.getString("status");
                if (!Arrays.asList("ready", "cancelled", "interrupted", "failed").contains(job.status)) job.status = "interrupted";
                job.error = value.optString("error", job.status.equals("failed") ? "download" : "");
                if (!DownloadFailure.validCode(job.error)) job.error = "download";
                if (job.title.length() > 300) throw new IOException("Invalid download title");
                this.jobs.put(job.id, job);
                if (job.status.equals("ready") && this.file(job) == null) { job.status = "failed"; job.error = "missing"; }
            }
        } catch (FileNotFoundException missing) { /* First use. */ }
        catch (Exception failure) { throw new IOException("Cannot read offline downloads; existing files were kept", failure); }
    }

    private void save() throws IOException {
        JSONArray entries = new JSONArray();
        for (Job job : this.jobs.values()) entries.put(new JSObject().put("id", job.id).put("url", job.source.url).put("title", job.title).put("audioOnly", job.audioOnly).put("quality", job.quality)
            .put("status", job.status).put("error", job.error).put("filename", job.filename).put("bytes", job.bytes).put("height", job.height).put("audioBitrateKbps", job.audioBitrateKbps).put("duration", job.duration).put("favorite", job.favorite).put("used", job.used).put("trashedAt", job.trashedAt));
        byte[] data = new JSObject().put("version", 1).put("autoAudio", this.autoAudio).put("cached", new JSONArray(this.cached)).put("items", entries).toString().getBytes(StandardCharsets.UTF_8);
        if (data.length > 2 * 1024 * 1024) throw new IOException("Download index is full");
        FileOutputStream output = this.index.startWrite();
        try { output.write(data); this.index.finishWrite(output); }
        catch (IOException failure) { this.index.failWrite(output); throw failure; }
    }

    synchronized Job start(String url, boolean audioOnly, int quality, String retryId) throws IOException {
        if (!this.active.isEmpty()) throw new IllegalStateException("A download is running. Cancel it or wait for it to finish.");
        Job job = retryId == null ? new Job(Source.of(url), audioOnly, quality) : this.jobs.get(retryId);
        if (job == null) throw new IllegalArgumentException("This download is not in the list. Add its YouTube link again.");
        Job previous = this.jobs.get(job.id);
        if (previous != null && previous.status.equals("ready") && this.file(previous) != null) { if (previous.trashedAt != 0) { previous.trashedAt = 0; this.save(); } return previous; }
        if (previous != null) job = previous;
        this.directory(job.id);
        if (!job.filename.isEmpty()) {
            File old = DownloadProtocol.ownedFile(this.directory(job.id), job.source.key, new File(this.directory(job.id), job.filename).getPath());
            if (old.exists() && (!old.isFile() || old.length() != job.bytes || old.length() == 0)) this.quarantine(job.id, old);
        }
        job.status = "downloading";
        job.error = "";
        job.percent = 0;
        job.part = 0;
        job.height = 0;
        job.audioBitrateKbps = 0;
        job.duration = 0;
        job.format = "";
        job.reused = 0;
        job.trashedAt = 0;
        this.jobs.put(job.id, job);
        try { this.save(); }
        catch (IOException failure) { job.status = "failed"; job.error = "storage"; throw failure; }
        this.active = job.id;
        return job;
    }

    synchronized File directory(String id) throws IOException {
        if (!id.matches(ID_PATTERN)) throw new IOException("Invalid download identity");
        File directory = new File(this.root, id).getCanonicalFile();
        if (!this.root.equals(directory.getParentFile())) throw new IOException("Invalid download directory");
        if (!directory.isDirectory() && !directory.mkdirs()) throw new IOException("Cannot create download directory");
        return directory;
    }

    synchronized boolean running(String id) { return this.active.equals(id); }

    synchronized boolean autoAudio() { return this.autoAudio; }

    synchronized void autoAudio(boolean enabled) throws IOException {
        boolean previous = this.autoAudio;
        this.autoAudio = enabled;
        try { this.save(); }
        catch (IOException failure) { this.autoAudio = previous; throw failure; }
    }

    synchronized void favorite(String id, boolean favorite) throws IOException {
        Job job = this.jobs.get(id);
        if (job == null) throw new IllegalArgumentException("This download is not in the list");
        boolean previous = job.favorite, cached = favorite && this.cached.remove(id);
        job.favorite = favorite;
        try { this.save(); }
        catch (IOException failure) { job.favorite = previous; if (cached) this.cached.add(id); throw failure; }
    }

    /** The next download with this identity is only a cache. A download that the person asked for stays as it is. */
    synchronized void cacheOnly(String id) throws IOException { if (!this.jobs.containsKey(id) && this.cached.add(id)) this.save(); }
    /** The person wants this download: it leaves the cache and Trash. */
    synchronized void keep(String id) throws IOException {
        Job job = this.jobs.get(id); boolean changed = this.cached.remove(id);
        if (job != null && job.trashedAt != 0) { job.trashedAt = 0; changed = true; }
        if (changed) this.save();
    }
    /** Playback opened the file. */
    synchronized void used(String id) throws IOException { Job job = this.jobs.get(id); if (job != null) { job.used = System.currentTimeMillis(); this.save(); } }
    synchronized long cachedBytes() { long bytes = 0; for (String id : this.cached) { Job job = this.jobs.get(id); if (job != null && job.status.equals("ready")) bytes += job.bytes; } return bytes; }
    /** Ready cached files for the rules of the cache. */
    synchronized JSONArray cachedFiles(StorageCleanup.Playing playing) throws Exception {
        JSONArray result = new JSONArray();
        for (String id : this.cached) { Job job = this.jobs.get(id); if (job != null && job.status.equals("ready")) result.put(new JSONObject().put("id", id).put("bytes", job.bytes).put("used", job.used).put("busy", id.equals(playing.downloadId) || job.source.id.equals(playing.sourceId))); }
        return result;
    }
    /** Files in Trash, see TrashedFile in src/storage-policy.ts. */
    synchronized JSArray trashedFiles() { JSArray result = new JSArray(); for (Job job : this.jobs.values()) if (job.trashedAt != 0) result.put(new JSObject().put("id", job.id).put("url", job.source.url).put("name", job.title).put("trashedAt", job.trashedAt).put("audioOnly", job.audioOnly).put("bytes", job.bytes)); return result; }
    synchronized List<String> ofSource(String sourceId) { List<String> result = new ArrayList<>(); for (Job job : this.jobs.values()) if (job.source.id.equals(sourceId)) result.add(job.id); return result; }

    /** Moves complete files to Trash and back, or deletes them for ever. A complete file is deleted only from Trash or from the cache. */
    synchronized void files(String action, List<String> ids, String playingId, String playingSourceId) throws IOException {
        checkIds(ids);
        if (action.equals("purge")) {
            List<String> selected = new ArrayList<>(); for (String id : ids) { Job job = this.jobs.get(id); if (job != null && (job.trashedAt != 0 || this.cached.contains(id) || this.file(job) == null)) selected.add(id); }
            if (!selected.isEmpty()) this.remove(selected, playingId, playingSourceId);
            return;
        }
        if (!action.equals("trash") && !action.equals("restore")) throw new IllegalArgumentException("Unknown file action");
        LinkedHashMap<Job, Long> before = new LinkedHashMap<>();
        for (String id : ids) {
            Job job = this.jobs.get(id); boolean trash = action.equals("trash");
            if (job == null || trash == (job.trashedAt != 0) || trash && (job.favorite || id.equals(playingId) || job.source.id.equals(playingSourceId) || this.file(job) == null)) continue;
            before.put(job, job.trashedAt); job.trashedAt = trash ? System.currentTimeMillis() : 0;
        }
        try { if (!before.isEmpty()) this.save(); }
        catch (IOException failure) { before.forEach((job, time) -> job.trashedAt = time); throw failure; }
    }
    private static void checkIds(List<String> ids) {
        if (ids.isEmpty() || ids.size() > 100 || new java.util.LinkedHashSet<>(ids).size() != ids.size()) throw new IllegalArgumentException("Select one to 100 downloads");
        for (String id : ids) if (id == null || !id.matches(ID_PATTERN)) throw new IllegalArgumentException("Invalid download identity");
    }

    private void removalFiles(File directory, File file, List<File> files, int depth) throws IOException {
        File checked = file.getCanonicalFile();
        if (depth > 32 || files.size() >= 10000 || !checked.equals(file.getAbsoluteFile()) || (!checked.equals(directory) && !checked.getPath().startsWith(directory.getPath() + File.separator))) throw new IOException("Invalid offline file location");
        if (checked.isDirectory()) {
            File[] children = checked.listFiles();
            if (children == null) throw new IOException("Cannot read offline directory");
            for (File child : children) this.removalFiles(directory, child, files, depth + 1);
        }
        files.add(checked);
    }

    synchronized int remove(List<String> ids, String playingId) throws IOException { return this.remove(ids, playingId, ""); }

    synchronized int remove(List<String> ids, String playingId, String playingSourceId) throws IOException {
        checkIds(ids);
        int removed = 0;
        for (String id : ids) {
            Job job = this.jobs.get(id);
            if (job == null || job.favorite || id.equals(playingId) || job.source.id.equals(playingSourceId) || this.running(id) || Arrays.asList("downloading", "finishing", "cancelling").contains(job.status)) continue;
            File directory = this.directory(id);
            List<File> files = new ArrayList<>();
            this.removalFiles(directory, directory, files, 0);
            this.jobs.remove(id); boolean cached = this.cached.remove(id);
            try { this.save(); }
            catch (IOException failure) { this.jobs.put(id, job); if (cached) this.cached.add(id); throw failure; }
            try { for (File file : files) if (file.exists() && !file.delete()) throw new IOException("Cannot remove offline media"); }
            catch (IOException failure) { job.status = "failed"; job.error = "storage"; job.filename = ""; job.trashedAt = 0; this.jobs.put(id, job); this.save(); throw failure; }
            removed++;
        }
        return removed;
    }

    synchronized void quarantine(String id, File file) throws IOException {
        Job job = this.jobs.get(id);
        if (job == null) throw new IOException("Unknown completed download");
        File owned = DownloadProtocol.ownedFile(this.directory(id), job.source.key, file.getPath());
        if (!owned.exists()) return;
        File rejected = new File(this.directory(id), ".rejected").getCanonicalFile();
        if (!this.directory(id).equals(rejected.getParentFile()) || (!rejected.isDirectory() && !rejected.mkdir())) throw new IOException("Cannot retain the damaged file");
        for (int idx = 1; idx <= 10000; idx++) {
            File target = new File(rejected, owned.getName() + "." + idx);
            if (target.exists()) continue;
            if (!owned.renameTo(target)) throw new IOException("Cannot retain the damaged file");
            return;
        }
        throw new IOException("Too many damaged copies");
    }

    synchronized Job job(String id) {
        Job saved = this.jobs.get(id);
        if (saved == null) return null;
        Job copy = new Job(saved.source, saved.audioOnly, saved.quality);
        copy.title = saved.title; copy.status = saved.status; copy.error = saved.error; copy.percent = saved.percent; copy.total = saved.total; copy.part = saved.part;
        copy.favorite = saved.favorite; copy.bytes = saved.bytes; copy.height = saved.height; copy.audioBitrateKbps = saved.audioBitrateKbps; copy.duration = saved.duration; copy.format = saved.format; copy.reused = saved.reused; copy.used = saved.used; copy.trashedAt = saved.trashedAt;
        return copy;
    }
    synchronized List<Copy> readyCopies() throws IOException { List<Copy> copies = new ArrayList<>(); for (Job job : this.jobs.values()) { if (!"ready".equals(job.status)) continue; Copy copy = this.copy(job); if (copy != null) copies.add(copy); if (copies.size() > 1000) throw new IOException("Too many offline copies for one background pass"); } return copies; }

    /** All downloads for the table of files. Only a ready one has a file that other code can read. */
    synchronized JSONArray deviceFiles() throws Exception {
        JSONArray result = new JSONArray();
        for (Job job : this.jobs.values()) {
            Copy copy = this.file(job); String status = copy != null ? "ready" : this.running(job.id) ? "running" : job.status.equals("failed") ? "error" : "waiting";
            result.put(LibraryPlayer.entry(job.source.id, job.title, this.cached.contains(job.id) ? "cache" : "downloaded", !job.audioOnly, status, copy == null ? "download:" + job.id : copy.file.getPath(), copy == null ? 0 : job.bytes).put("url", job.source.url).put("quality", job.audioOnly ? JSONObject.NULL : job.quality).put("used", (job.trashedAt != 0 ? job.trashedAt : job.used) / 1000).put("trashed", job.trashedAt != 0));
        }
        return result;
    }
    /** Takes a complete file as the download of a recording. */
    synchronized void adopt(String url, String title, boolean audioOnly, File file, String extension) throws IOException {
        Job job = new Job(Source.of(url), audioOnly, 720); Job previous = this.jobs.get(job.id);
        if (this.running(job.id)) throw new IOException("This recording is downloading now");
        if (previous != null) { if (this.file(previous) != null) { this.keep(job.id); return; } job = previous; }
        File directory = this.directory(job.id), target = DownloadProtocol.ownedFile(directory, job.source.key, new File(directory, "media." + extension).getPath());
        if (target.exists()) this.quarantine(job.id, target);
        if (!file.renameTo(target)) throw new IOException("Cannot move the file to the downloads");
        if (!title.isEmpty()) job.title = title;
        job.filename = target.getName(); job.bytes = target.length(); job.percent = 100; job.status = "ready"; job.error = ""; job.trashedAt = 0; job.used = System.currentTimeMillis();
        this.cached.remove(job.id); this.jobs.put(job.id, job); this.save();
    }

    synchronized void requestCancel(String id) { Job job = this.jobs.get(id); if (job != null && this.running(id)) job.status = "cancelling"; }

    synchronized void title(String id, String title) {
        Job job = this.jobs.get(id);
        if (job != null && this.running(id)) job.title = title.substring(0, Math.min(300, title.length()));
    }

    synchronized void progress(String id, DownloadProtocol.Progress progress) {
        Job job = this.jobs.get(id);
        if (job == null || !this.running(id) || job.status.equals("cancelling")) return;
        job.status = "downloading";
        if (!job.format.equals(progress.format)) { job.format = progress.format; ++job.part; }
        job.bytes = progress.downloaded;
        job.total = progress.total;
        job.speed = progress.speed;
        job.eta = progress.eta;
        job.percent = progress.percent;
    }

    // Bytes already in the shared playback cache when an audio transfer starts. They do not count as new traffic.
    synchronized void reused(String id, long bytes) { Job job = this.jobs.get(id); if (job != null && this.running(id)) job.reused = Math.max(0, bytes); }

    synchronized void finishing(String id) { Job job = this.jobs.get(id); if (job != null && this.running(id) && !job.status.equals("cancelling")) job.status = "finishing"; }

    synchronized void mediaFacts(String id, int height, double audioBitrateKbps, double duration) {
        Job job = this.jobs.get(id);
        if (job == null || !this.running(id) || job.status.equals("cancelling")) return;
        job.height = height > 0 && height <= 16384 ? height : 0;
        job.audioBitrateKbps = Double.isFinite(audioBitrateKbps) && audioBitrateKbps > 0 && audioBitrateKbps <= 100000 ? audioBitrateKbps : 0;
        job.duration = Double.isFinite(duration) && duration > 0 && duration <= DownloadProtocol.MAX_DURATION ? duration : 0;
    }

    synchronized void finish(String id, String status, String error, File file) throws IOException {
        if (!this.running(id)) return;
        Job job = this.jobs.get(id);
        try {
            if (job.status.equals("cancelling")) { status = "cancelled"; error = ""; file = null; }
            if (file != null) { job.filename = DownloadProtocol.completedFile(this.directory(id), job.source.key, file.getPath()).getName(); job.bytes = file.length(); job.percent = 100; job.used = System.currentTimeMillis(); }
            job.status = status;
            job.error = error;
            this.save();
        }
        catch (IOException failure) { job.status = "failed"; job.error = "storage"; throw failure; }
        finally { this.active = ""; }
    }

    /** The file for playback and other uses. A file in Trash is not used. */
    private Copy copy(Job job) { return job.trashedAt != 0 ? null : this.file(job); }
    private Copy file(Job job) {
        if (!job.status.equals("ready") || job.filename.isEmpty()) return null;
        try {
            File file = DownloadProtocol.completedFile(this.directory(job.id), job.source.key, new File(this.directory(job.id), job.filename).getPath());
            return file.length() == job.bytes ? new Copy(job, file) : null;
        } catch (IOException failure) { return null; }
    }

    synchronized Copy ready(String sourceId, boolean video, String preferred) {
        if (preferred != null && !preferred.isEmpty()) {
            Job job = this.jobs.get(preferred);
            if (job != null && job.source.id.equals(sourceId) && (!video || !job.audioOnly)) { Copy copy = this.copy(job); if (copy != null) return copy; }
            return null;
        }
        List<Job> entries = new ArrayList<>(this.jobs.values());
        entries.sort((first, second) -> Integer.compare(first.audioOnly && !video ? 2000 : first.quality, second.audioOnly && !video ? 2000 : second.quality));
        for (int idx = entries.size() - 1; idx >= 0; idx--) {
            Job job = entries.get(idx);
            if (job.source.id.equals(sourceId) && (!video || !job.audioOnly)) { Copy copy = this.copy(job); if (copy != null) return copy; }
        }
        return null;
    }

    synchronized Copy exact(String id) { Job job = this.jobs.get(id); return job == null ? null : this.copy(job); }

    synchronized JSObject snapshot() {
        JSArray items = new JSArray();
        List<Job> entries = new ArrayList<>(this.jobs.values());
        for (int idx = entries.size() - 1; idx >= 0; idx--) {
            Job job = entries.get(idx);
            if (job.status.equals("ready") && this.file(job) == null) { job.status = "failed"; job.error = "missing"; job.trashedAt = 0; }
            if (job.trashedAt == 0) items.put(job.snapshot().put("cached", this.cached.contains(job.id)));
        }
        return new JSObject().put("items", items).put("activeId", this.active.isEmpty() ? JSONObject.NULL : this.active).put("autoAudio", this.autoAudio).put("managementSupported", true).put("trash", this.trashedFiles());
    }
}
