cmake_minimum_required(VERSION 3.24)
project(RacingAudioPreview LANGUAGES C CXX)
# Use just the project's static SPC700 and DSP. No SDL, network or game binary.
get_filename_component(GAME "${CMAKE_CURRENT_SOURCE_DIR}/../../../game" ABSOLUTE)
set(AUDIO "${GAME}/runtime/v10_2_audio")
set(SMP "${GAME}/generated/current/v10_2/smp")
file(GLOB DRIVER "${SMP}/smp_exact_*.cpp")
option(RNR_COMPARE_SCORE "Run native audio against the reference" OFF)
if(RNR_COMPARE_SCORE)
    set(frontend compare.cpp "${GAME}/runtime/rnr_score15.c" "${GAME}/runtime/rnr_mixer15.c")
else()
    set(frontend preview.cpp)
endif()
add_executable(audio_preview
    ${frontend}
    "${AUDIO}/sc_static_apu.cpp"
    "${AUDIO}/dsp/project_static_dsp.c"
    "${AUDIO}/smp/smp.cpp"
    ${DRIVER})
target_compile_features(audio_preview PRIVATE c_std_11 cxx_std_17)
target_compile_definitions(audio_preview PRIVATE SC_SMP_AOT=1)
if(RNR_COMPARE_SCORE)
    target_include_directories(audio_preview PRIVATE "${GAME}/runtime")
    target_compile_definitions(audio_preview PRIVATE RNR_LIBRARY=1 RNR_COMPARE_SCORE=1)
endif()
target_include_directories(audio_preview PRIVATE "${AUDIO}" "${AUDIO}/dsp" "${AUDIO}/smp" "${SMP}")
if(MSVC)
    target_compile_options(audio_preview PRIVATE /MP /W0)
endif()
