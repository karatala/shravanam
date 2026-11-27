package org.karatala.shravanam.player;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioTrack;
import android.speech.tts.TextToSpeech;
import android.speech.tts.Voice;
import com.getcapacitor.JSObject;
import java.io.DataInputStream;
import java.io.IOException;
import java.util.Comparator;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;
import org.json.JSONArray;

final class SleepAudio {
    interface VoiceSelector { String choose(JSONArray voices, String requested, String language); }
    private final Context context;
    private final VoiceSelector selectVoice;
    private AudioTrack signal;
    private TextToSpeech speech;
    private boolean speechReady, closed;
    private Runnable pendingSpeech;
    JSONArray voices = new JSONArray();
    String error = "";

    SleepAudio(Context context, VoiceSelector selectVoice) { this.context = context.getApplicationContext(); this.selectVoice = selectVoice; }

    void startSignal(double seconds, float volume) throws IOException {
        this.startSignal(seconds, volume, "brown");
    }

    void startSignal(double seconds, float volume, String sound) throws IOException {
        this.playSignal(this.signalData(seconds, sound), volume);
    }

    void startPattern(byte[] bytes, float volume) throws IOException {
        if (bytes.length == 0 || bytes.length > 30 * 8000 * 2 || bytes.length % 2 != 0) throw new IOException("Invalid notification PCM");
        this.playSignal(bytes, Math.max(0f, Math.min(1f, volume)));
    }

    void startResetSignal(double seconds, double gapSeconds, float volume) throws IOException {
        this.startResetSignal(seconds, gapSeconds, volume, "brown");
    }

    void startResetSignal(double seconds, double gapSeconds, float volume, String sound) throws IOException {
        this.playSignal(resetSignalData(this.signalData(seconds, sound), (int) Math.round(gapSeconds * 8000) * 2), volume);
    }

    static byte[] resetSignalData(byte[] burst, int gapBytes) {
        byte[] result = new byte[burst.length * 2 + Math.max(0, gapBytes)];
        System.arraycopy(burst, 0, result, 0, burst.length);
        System.arraycopy(burst, 0, result, burst.length + Math.max(0, gapBytes), burst.length);
        return result;
    }

    private byte[] signalData(double seconds, String sound) throws IOException {
        final int rate = 8000;
        int count = Math.max(1, Math.min(30 * rate, (int) Math.round(seconds * rate)));
        byte[] bytes = new byte[count * 2];
        int resource = "tone".equals(sound) ? R.raw.shravanam_sleep_tone : "white".equals(sound) ? R.raw.shravanam_sleep_white : R.raw.shravanam_sleep_noise;
        try (DataInputStream input = new DataInputStream(this.context.getResources().openRawResource(resource))) {
            input.readFully(bytes);
        }
        int fade = Math.min(count / 2, rate / 5);
        for (int idx = 0; idx < fade; idx++) {
            scaleSample(bytes, idx, idx / (double) fade);
            scaleSample(bytes, count - 1 - idx, idx / (double) fade);
        }
        return bytes;
    }

    private void playSignal(byte[] bytes, float volume) throws IOException {
        this.stopSignal();
        final int rate = 8000;
        AudioFormat format = new AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(rate).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build();
        this.signal = new AudioTrack.Builder().setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
            .setAudioFormat(format).setBufferSizeInBytes(Math.max(bytes.length, AudioTrack.getMinBufferSize(rate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT))).setTransferMode(AudioTrack.MODE_STATIC).build();
        try {
            if (this.signal.write(bytes, 0, bytes.length) != bytes.length) throw new IOException("Incomplete sleep signal");
            this.signal.setVolume(volume);
            this.signal.play();
        } catch (IOException | RuntimeException failure) {
            this.stopSignal();
            throw failure;
        }
    }

    private static void scaleSample(byte[] bytes, int idx, double gain) {
        int offset = idx * 2;
        short sample = (short) ((bytes[offset] & 255) | (bytes[offset + 1] << 8));
        short scaled = (short) Math.round(sample * gain);
        bytes[offset] = (byte) scaled;
        bytes[offset + 1] = (byte) (scaled >> 8);
    }

    void stopSignal() {
        if (this.signal != null) {
            this.signal.release();
            this.signal = null;
        }
    }

    private List<Voice> offlineVoices() {
        Set<Voice> installed = this.speech.getVoices();
        if (installed == null) return java.util.Collections.emptyList();
        return installed.stream().filter(voice -> !voice.isNetworkConnectionRequired() && (voice.getFeatures() == null || !voice.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)))
            .sorted(Comparator.comparing(Voice::getName)).collect(Collectors.toList());
    }

    private JSONArray voiceList(List<Voice> installed) {
        JSONArray result = new JSONArray();
        for (Voice voice : installed) result.put(new JSObject().put("id", voice.getName()).put("name", voice.getName()).put("language", voice.getLocale().toLanguageTag()));
        return result;
    }

    void loadVoices() {
        if (this.speechReady) { this.voices = this.voiceList(this.offlineVoices()); return; }
        if (this.speech != null) return;
        this.speech = new TextToSpeech(this.context, status -> new android.os.Handler(android.os.Looper.getMainLooper()).post(() -> {
            if (this.closed) return;
            if (status != TextToSpeech.SUCCESS) {
                this.error = "Cannot start speech. Install an offline system voice and try again. / Не удалось включить озвучивание. Установите офлайн-голос в настройках Android и повторите.";
                this.pendingSpeech = null;
                if (this.speech != null) this.speech.shutdown();
                this.speech = null;
                return;
            }
            this.speechReady = true;
            this.voices = this.voiceList(this.offlineVoices());
            Runnable pending = this.pendingSpeech;
            this.pendingSpeech = null;
            if (pending != null) pending.run();
        }));
    }

    void speak(String voiceId, String text, String language) {
        if (!this.speechReady) {
            this.pendingSpeech = () -> this.speak(voiceId, text, language);
            this.loadVoices();
            return;
        }
        List<Voice> available = this.offlineVoices();
        this.voices = this.voiceList(available);
        String chosen = this.selectVoice.choose(this.voices, voiceId, language);
        Voice selected = available.stream().filter(voice -> voice.getName().equals(chosen)).findFirst().orElse(null);
        if (selected == null || this.speech.setVoice(selected) != TextToSpeech.SUCCESS || this.speech.speak(text, TextToSpeech.QUEUE_FLUSH, null, "shravanam-clock") == TextToSpeech.ERROR)
            this.error = "Cannot speak with this voice. Install an offline voice for your language or English. / Не удалось озвучить время. Установите офлайн-голос своего языка или английского.";
    }

    void stopSpeech() {
        this.pendingSpeech = null;
        if (this.speechReady) this.speech.stop();
    }

    void close() {
        this.closed = true;
        this.stopSignal();
        this.stopSpeech();
        if (this.speech != null) this.speech.shutdown();
    }
}
