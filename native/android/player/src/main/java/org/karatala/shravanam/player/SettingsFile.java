package org.karatala.shravanam.player;

import java.math.BigDecimal;
import java.util.Arrays;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;
import java.util.regex.Pattern;
import org.json.JSONObject;
import org.json.JSONTokener;

/**
 * The settings of this device as the INI text of config.ini, and their readable copy in the shared folder, sync/<device>.ini.
 * [Shared] has the names of the desktop application. The sections "Android ..." have one JSON value on each line and only Android reads them.
 * The copy is plain text, so `copy` leaves out everything that looks like a secret, a path or a file permission.
 */
final class SettingsFile {
    static final String SHARED = "Shared", SYNC = "Sync", CACHE = "Cache", TRASH = "Trash", COVERS = "Covers", COPY = "Copy", INTERFACE = "interface";
    /** Player stores with settings and their sections. */
    private static final Map<String, String> SECTIONS = new LinkedHashMap<>();
    static {
        SECTIONS.put("shravanam.playback", "Android player"); SECTIONS.put("shravanam.sleep", "Android sleep"); SECTIONS.put("shravanam-interface", "Android language");
        SECTIONS.put("video-captions", "Android captions"); SECTIONS.put("site-configs", "Android site rules"); SECTIONS.put(INTERFACE, "Android interface"); SECTIONS.put("sync", SYNC); SECTIONS.put("cache", CACHE); SECTIONS.put("trash", TRASH); SECTIONS.put("covers", COVERS);
    }
    /** Sections with the names and the plain values of the desktop application. */
    private static final List<String> PLAIN = Arrays.asList("sync", "cache", "trash", "covers");
    private static final String[][] SHARED_KEYS = { { "Speed", "speed" }, { "SeekBack", "backward" }, { "SeekForward", "forward" } };
    private static final List<String> PLAYER = Arrays.asList("speed", "backward", "forward", "repeat", "shuffle", "preload-next", "notification-buttons", "volume-keys"), SLEEP = Arrays.asList("defaultsVersion", "settings", "speech");
    private static final Pattern SECRET_NAME = Pattern.compile("(?i).*(password|passwd|secret|token|cookie|credential|authorization|api-?key|private-?key).*");
    private static final Pattern SECRET_VALUE = Pattern.compile("(?i)(content|file)://|(^|[\"\\s])/(storage|sdcard|data|mnt)/|\"[^\"]*(password|passwd|secret|token|cookie|credential|authorization)[^\"]*\"\\s*:");
    private SettingsFile() { }

    /** Other values of the stores are the state of playback. The sleep timer has both in one text, see `split`. */
    static boolean isSetting(String store, String key) {
        switch (store) {
            case "shravanam.playback": return PLAYER.contains(key);
            case "video-captions": return key.equals("languages");
            case "shravanam-interface": case "site-configs": case INTERFACE: case "sync": case "cache": case "trash": case "covers": return true;
            default: return false;
        }
    }

    static Map<String, Map<String, String>> parse(String source) throws Exception {
        Map<String, Map<String, String>> result = new LinkedHashMap<>(); Map<String, String> section = null;
        for (String line : (source.startsWith("\uFEFF") ? source.substring(1) : source).split("\r?\n")) {
            String text = line.trim();
            if (text.isEmpty() || text.startsWith(";") || text.startsWith("#")) continue;
            if (text.startsWith("[") && text.endsWith("]")) { section = new TreeMap<>(String.CASE_INSENSITIVE_ORDER); if (result.put(text.substring(1, text.length() - 1).trim(), section) != null) throw new Exception("Repeated settings section"); continue; }
            int separator = line.indexOf('=');
            if (section == null || separator < 1 || section.put(line.substring(0, separator).trim(), line.substring(separator + 1).trim()) != null) throw new Exception("Incorrect settings line");
        }
        return result;
    }
    static String render(Map<String, Map<String, String>> sections) {
        StringBuilder text = new StringBuilder();
        for (Map.Entry<String, Map<String, String>> section : sections.entrySet()) {
            if (section.getValue().isEmpty()) continue;
            if (text.length() > 0) text.append('\n');
            text.append('[').append(section.getKey()).append("]\n");
            for (Map.Entry<String, String> value : section.getValue().entrySet()) text.append(value.getKey()).append('=').append(value.getValue()).append('\n');
        }
        return text.toString();
    }

    /** All settings of the stores by section. */
    static Map<String, Map<String, String>> sections(Map<String, Map<String, Object>> stores) throws Exception {
        Map<String, Map<String, String>> result = new LinkedHashMap<>(); result.put(SHARED, shared(stores.get("shravanam.playback")));
        for (Map.Entry<String, String> item : SECTIONS.entrySet()) {
            String store = item.getKey(); Map<String, String> section = new TreeMap<>(String.CASE_INSENSITIVE_ORDER); result.put(item.getValue(), section);
            Map<String, Object> values = stores.get(store);
            if (values == null) continue;
            if (store.equals("shravanam.sleep")) { if (values.get("state") instanceof String) { JSONObject state = new JSONObject((String) values.get("state")); for (String key : SLEEP) if (state.has(key)) section.put(key, state.get(key).toString()); } continue; }
            for (Map.Entry<String, Object> value : values.entrySet()) {
                boolean common = store.equals("shravanam.playback") && Arrays.asList("speed", "backward", "forward").contains(value.getKey());
                if (!common && isSetting(store, value.getKey())) section.put(value.getKey(), PLAIN.contains(store) ? value.getValue().toString() : write(value.getValue()));
            }
        }
        return result;
    }
    /** The state of a store without its settings. */
    static Map<String, Object> state(String store, Map<String, Object> values) throws Exception {
        Map<String, Object> result = new HashMap<>();
        for (Map.Entry<String, Object> value : values.entrySet()) if (!isSetting(store, value.getKey())) result.put(value.getKey(), value.getValue());
        if (store.equals("shravanam.sleep") && result.get("state") instanceof String) { JSONObject state = new JSONObject((String) result.get("state")); for (String key : SLEEP) state.remove(key); result.put("state", state.toString()); }
        return result;
    }
    /** Puts the settings of the sections into the stores. The other values of the stores stay. */
    static void apply(Map<String, Map<String, String>> sections, Map<String, Map<String, Object>> stores) throws Exception {
        Map<String, String> shared = section(sections, SHARED);
        if (shared != null) stores.get("shravanam.playback").putAll(readShared(shared));
        for (Map.Entry<String, String> item : SECTIONS.entrySet()) {
            String store = item.getKey(); Map<String, String> section = section(sections, item.getValue()); Map<String, Object> values = stores.get(store);
            if (section == null || values == null) continue;
            if (store.equals("shravanam.sleep")) {
                JSONObject state = new JSONObject(values.get("state") instanceof String ? (String) values.get("state") : "{}");
                for (String key : SLEEP) if (section.containsKey(key)) state.put(key, new JSONTokener(section.get(key)).nextValue());
                values.put("state", state.toString());
            } else for (Map.Entry<String, String> value : section.entrySet()) if (isSetting(store, value.getKey())) values.put(value.getKey(), PLAIN.contains(store) ? value.getValue() : read(value.getValue()));
        }
    }

    /** The readable copy for the shared folder. The time is the last line, so an incomplete copy has no time and is not used. */
    static String copy(Map<String, Map<String, String>> sections, String device, long changed) {
        Map<String, Map<String, String>> result = new LinkedHashMap<>();
        for (Map.Entry<String, Map<String, String>> section : sections.entrySet()) {
            if (!Arrays.asList(SHARED, CACHE, TRASH).contains(section.getKey()) && !section.getKey().startsWith("Android ")) continue;
            Map<String, String> safe = new TreeMap<>(String.CASE_INSENSITIVE_ORDER);
            if (section.getKey().equals(SHARED)) safe = section.getValue();
            else for (Map.Entry<String, String> value : section.getValue().entrySet()) if (!SECRET_NAME.matcher(value.getKey()).matches() && !SECRET_VALUE.matcher(value.getValue().replace("\\/", "/").replace("\\\"", "\"")).find()) safe.put(value.getKey(), value.getValue());
            result.put(section.getKey(), safe);
        }
        Map<String, String> facts = new LinkedHashMap<>(); facts.put("Device", device); facts.put("Changed", Long.toString(changed)); result.put(COPY, facts);
        return render(result);
    }
    static final class Copy { final Map<String, Map<String, String>> sections; final String device, shared; final long changed; Copy(Map<String, Map<String, String>> sections, String device, String shared, long changed) { this.sections = sections; this.device = device; this.shared = shared; this.changed = changed; } }
    /** Null: the copy is not complete or a value of [Shared] is not correct. */
    static Copy readCopy(String text) {
        try {
            Map<String, Map<String, String>> sections = parse(text); Map<String, String> facts = section(sections, COPY), shared = section(sections, SHARED); String changed = facts == null ? null : facts.get("Changed");
            if (changed == null || !changed.matches("\\d{1,15}")) return null;
            return new Copy(sections, facts.get("Device"), sharedText(readShared(shared == null ? new HashMap<>() : shared)), Long.parseLong(changed));
        } catch (Exception damaged) { return null; }
    }

    /** The section [Shared] as text. Equal settings give the same text here and on the desktop. */
    static String sharedText(Map<String, Object> player) { Map<String, Map<String, String>> sections = new LinkedHashMap<>(); sections.put(SHARED, shared(player)); return render(sections); }
    static Map<String, Object> readSharedText(String text) throws Exception { return readShared(section(parse(text), SHARED)); }
    private static Map<String, String> shared(Map<String, Object> player) {
        Map<String, String> result = new LinkedHashMap<>(); Object speed = player == null ? null : player.get("speed"), backward = player == null ? null : player.get("backward"), forward = player == null ? null : player.get("forward");
        result.put("Speed", speed instanceof Number ? number((Number) speed) : "1"); result.put("SeekBack", backward instanceof Number ? number((Number) backward) : "15"); result.put("SeekForward", forward instanceof Number ? number((Number) forward) : "30");
        return result;
    }
    private static Map<String, Object> readShared(Map<String, String> section) throws Exception {
        Map<String, Object> result = new HashMap<>(); double[][] limits = { { 0.25, 3, 1 }, { 1, 600, 15 }, { 1, 600, 30 } };
        for (int idx = 0; idx < SHARED_KEYS.length; idx++) {
            String text = section.get(SHARED_KEYS[idx][0]); double value = text == null ? limits[idx][2] : Double.parseDouble(text);
            if (!(value >= limits[idx][0] && value <= limits[idx][1])) throw new Exception("Incorrect shared setting");
            if (idx == 0) result.put(SHARED_KEYS[idx][1], (float) value); else result.put(SHARED_KEYS[idx][1], (int) Math.round(value));
        }
        return result;
    }

    private static Map<String, String> section(Map<String, Map<String, String>> sections, String name) { for (Map.Entry<String, Map<String, String>> section : sections.entrySet()) if (section.getKey().toLowerCase(Locale.ROOT).equals(name.toLowerCase(Locale.ROOT))) return section.getValue(); return null; }
    private static String number(Number value) { return new BigDecimal(value.toString()).stripTrailingZeros().toPlainString(); }
    private static String write(Object value) { return value instanceof String ? JSONObject.quote((String) value) : value instanceof Number ? number((Number) value) : value.toString(); }
    private static Object read(String text) throws Exception {
        if (text.startsWith("\"")) return new JSONTokener(text).nextValue();
        if (text.equals("true") || text.equals("false")) return Boolean.valueOf(text);
        if (text.matches("-?\\d{1,9}")) return Integer.valueOf(text);
        return Float.valueOf(text);
    }
}
