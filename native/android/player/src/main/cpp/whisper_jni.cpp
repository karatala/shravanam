// JNI bridge between WhisperNative.java and the pinned whisper.cpp library.
#include <jni.h>
#include <algorithm>
#include <atomic>
#include <string>
#include <thread>
#include "whisper.h"

struct WhisperSession {
    whisper_context * context = nullptr;
    std::atomic<bool> cancelled{false};
};

struct ProgressTarget {
    JNIEnv * env;
    jobject listener;
    jmethodID method;
};

static void report_progress(whisper_context *, whisper_state *, int progress, void * data) {
    auto * target = static_cast<ProgressTarget *>(data);
    if (target->listener == nullptr) return;
    target->env->CallVoidMethod(target->listener, target->method, progress);
    if (target->env->ExceptionCheck()) target->env->ExceptionClear();
}

static bool stop_requested(void * data) {
    return static_cast<WhisperSession *>(data)->cancelled.load();
}

static void quiet_log(ggml_log_level, const char *, void *) {}

extern "C" JNIEXPORT jlong JNICALL Java_org_karatala_shravanam_player_WhisperNative_open(JNIEnv * env, jclass, jstring path) {
    whisper_log_set(quiet_log, nullptr);
    const char * chars = env->GetStringUTFChars(path, nullptr);
    if (chars == nullptr) return 0;
    whisper_context_params params = whisper_context_default_params();
    params.use_gpu = false;
    whisper_context * context = whisper_init_from_file_with_params(chars, params);
    env->ReleaseStringUTFChars(path, chars);
    if (context == nullptr) return 0;
    auto * session = new WhisperSession();
    session->context = context;
    return reinterpret_cast<jlong>(session);
}

extern "C" JNIEXPORT void JNICALL Java_org_karatala_shravanam_player_WhisperNative_cancel(JNIEnv *, jclass, jlong handle) {
    if (handle != 0) reinterpret_cast<WhisperSession *>(handle)->cancelled.store(true);
}

extern "C" JNIEXPORT void JNICALL Java_org_karatala_shravanam_player_WhisperNative_close(JNIEnv *, jclass, jlong handle) {
    if (handle == 0) return;
    auto * session = reinterpret_cast<WhisperSession *>(handle);
    whisper_free(session->context);
    delete session;
}

// Returns segments as UTF-8 lines "start<TAB>end<TAB>text" with times in milliseconds, or null after cancel or failure.
extern "C" JNIEXPORT jbyteArray JNICALL Java_org_karatala_shravanam_player_WhisperNative_transcribe(JNIEnv * env, jclass, jlong handle, jfloatArray samples, jint count, jstring language, jobject listener) {
    if (handle == 0 || samples == nullptr || count <= 0) return nullptr;
    auto * session = reinterpret_cast<WhisperSession *>(handle);
    if (session->cancelled.load()) return nullptr;
    const char * code = env->GetStringUTFChars(language, nullptr);
    std::string selected = code == nullptr ? "auto" : code;
    if (code != nullptr) env->ReleaseStringUTFChars(language, code);
    whisper_full_params params = whisper_full_default_params(WHISPER_SAMPLING_GREEDY);
    params.n_threads = std::max(1, std::min(4, static_cast<int>(std::thread::hardware_concurrency())));
    params.language = selected.c_str();
    params.translate = false;
    params.no_context = true;
    params.print_progress = false;
    params.print_realtime = false;
    params.print_special = false;
    params.print_timestamps = false;
    ProgressTarget target{env, listener, nullptr};
    if (listener != nullptr) {
        jclass type = env->GetObjectClass(listener);
        target.method = env->GetMethodID(type, "progress", "(I)V");
        env->DeleteLocalRef(type);
        if (target.method == nullptr) { env->ExceptionClear(); target.listener = nullptr; }
    }
    params.progress_callback = report_progress;
    params.progress_callback_user_data = &target;
    params.abort_callback = stop_requested;
    params.abort_callback_user_data = session;
    jfloat * pcm = env->GetFloatArrayElements(samples, nullptr);
    if (pcm == nullptr) return nullptr;
    int status = whisper_full(session->context, params, pcm, count);
    env->ReleaseFloatArrayElements(samples, pcm, JNI_ABORT);
    if (status != 0 || session->cancelled.load()) return nullptr;
    std::string output;
    const int segments = whisper_full_n_segments(session->context);
    for (int idx = 0; idx < segments; idx++) {
        std::string text = whisper_full_get_segment_text(session->context, idx);
        std::replace(text.begin(), text.end(), '\n', ' ');
        std::replace(text.begin(), text.end(), '\r', ' ');
        std::replace(text.begin(), text.end(), '\t', ' ');
        // whisper.cpp gives times in units of 10 ms.
        output += std::to_string(whisper_full_get_segment_t0(session->context, idx) * 10) + "\t" + std::to_string(whisper_full_get_segment_t1(session->context, idx) * 10) + "\t" + text + "\n";
    }
    jbyteArray result = env->NewByteArray(static_cast<jsize>(output.size()));
    if (result != nullptr) env->SetByteArrayRegion(result, 0, static_cast<jsize>(output.size()), reinterpret_cast<const jbyte *>(output.data()));
    return result;
}
