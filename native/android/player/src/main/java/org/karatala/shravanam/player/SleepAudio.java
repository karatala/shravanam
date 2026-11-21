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
    private final Context context;
    private AudioTrack signal;
    private TextToSpeech speech;
    private boolean speechReady, closed;
    private Runnable pendingSpeech;
    JSONArray voices = new JSONArray();
    String error = "";

    SleepAudio(Context context) { this.context = context.getApplicationContext(); }

    void startSignal(double seconds, float volume) throws IOException {
        this.stopSignal();
        final int rate = 8000;
        int count = Math.max(1, Math.min(30 * rate, (int) Math.round(seconds * rate)));
        byte[] bytes = new byte[count * 2];
        try (DataInputStream input = new DataInputStream(this.context.getResources().openRawResource(R.raw.shravanam_sleep_noise))) {
            input.readFully(bytes);
        }
        int fade = Math.min(count / 2, rate / 5);
        for (int idx = 0; idx < fade; idx++) {
            scaleSample(bytes, idx, idx / (double) fade);
            scaleSample(bytes, count - 1 - idx, idx / (double) fade);
        }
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

    void loadVoices() {
        if (this.speechReady || this.speech != null) return;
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
            this.voices = new JSONArray();
            for (Voice voice : this.offlineVoices()) this.voices.put(new JSObject().put("id", voice.getName()).put("name", voice.getName()).put("language", voice.getLocale().toLanguageTag()));
            Runnable pending = this.pendingSpeech;
            this.pendingSpeech = null;
            if (pending != null) pending.run();
        }));
    }

    void speak(String voiceId, String text) {
        if (!this.speechReady) {
            this.pendingSpeech = () -> this.speak(voiceId, text);
            this.loadVoices();
            return;
        }
        List<Voice> available = this.offlineVoices();
        Voice selected = "system-default".equals(voiceId) ? this.speech.getDefaultVoice() : null;
        if (selected == null || !available.contains(selected)) selected = available.stream().filter(voice -> voiceId.equals(voice.getName())).findFirst().orElse(null);
        if (selected == null && "system-default".equals(voiceId) && !available.isEmpty()) selected = available.get(0);
        if (selected == null || this.speech.setVoice(selected) != TextToSpeech.SUCCESS || this.speech.speak(text, TextToSpeech.QUEUE_FLUSH, null, "shravanam-clock") == TextToSpeech.ERROR)
            this.error = "Cannot speak with this voice. Load system voices and select an installed offline voice. / Не удалось озвучить время. Загрузите список голосов и выберите установленный офлайн-голос.";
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
