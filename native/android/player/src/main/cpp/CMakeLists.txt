cmake_minimum_required(VERSION 3.22)
project(shravanam_whisper CXX C)

# The pinned whisper.cpp submodule (vendor/whisper.cpp). Gradle gives its location, because the player module is copied into android/.
if(NOT WHISPER_SOURCE OR NOT EXISTS "${WHISPER_SOURCE}/CMakeLists.txt")
    message(FATAL_ERROR "whisper.cpp is missing. Run: git submodule update --init vendor/whisper.cpp")
endif()

set(CMAKE_CXX_STANDARD 17)
set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
set(WHISPER_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(WHISPER_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(WHISPER_BUILD_SERVER OFF CACHE BOOL "" FORCE)
set(WHISPER_ALL_WARNINGS OFF CACHE BOOL "" FORCE)
# OpenMP needs a separate runtime library in the APK; ggml uses its own threads without it.
set(GGML_OPENMP OFF CACHE BOOL "" FORCE)
# The build machine is not the phone: use the base instruction set of each ABI, so that older processors do not stop.
set(GGML_NATIVE OFF CACHE BOOL "" FORCE)
add_subdirectory("${WHISPER_SOURCE}" whisper)

add_library(shravanam_whisper SHARED whisper_jni.cpp)
target_link_libraries(shravanam_whisper PRIVATE whisper log)
if(NOT CMAKE_BUILD_TYPE STREQUAL "Debug")
    target_compile_options(shravanam_whisper PRIVATE -O3 -fvisibility=hidden)
    target_link_options(shravanam_whisper PRIVATE -Wl,--gc-sections -Wl,--exclude-libs,ALL)
endif()
