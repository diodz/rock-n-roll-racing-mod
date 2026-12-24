cmake_minimum_required(VERSION 3.24)
project(RockNRollRacingV10_2CoreValidation C CXX)

if(POLICY CMP0091)
    cmake_policy(SET CMP0091 NEW)
endif()
if(MSVC)
    set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")
endif()

set(CMAKE_C_STANDARD 11)
set(CMAKE_C_STANDARD_REQUIRED ON)
set(CMAKE_C_EXTENSIONS OFF)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

option(RNR_NATIVE_ONLY "Build the browser engine with native gameplay, video and audio" OFF)
if(RNR_NATIVE_ONLY)
    if(NOT EMSCRIPTEN)
        message(FATAL_ERROR "RNR_NATIVE_ONLY requires the browser toolchain")
    endif()
    set(machine_sources runtime/rnr_native_machine.c)
    set(sound_sources runtime/rnr_audio15.c runtime/rnr_score15.c runtime/rnr_mixer15.c)
else()
    file(GLOB V10_2_SCPU_SOURCES CONFIGURE_DEPENDS
        "${CMAKE_CURRENT_SOURCE_DIR}/generated/current/v10_2/scpu/*.c")
    set(cpu_video_sources runtime/v05c_static_cpu.c runtime/v10_2_ppu.c runtime/v10_2_renderer.c)
    set(machine_sources runtime/v10_2_machine.c generated/current/v10_2/timing/js_v10_2_timing.c)
    file(GLOB V10_2_SMP_SOURCES CONFIGURE_DEPENDS
        "${CMAKE_CURRENT_SOURCE_DIR}/generated/current/v10_2/smp/*.cpp")
    set(sound_sources runtime/v10_2_apu.cpp runtime/v10_2_audio/smp/smp.cpp
        runtime/v10_2_audio/dsp/project_static_dsp.c runtime/v10_2_audio/sc_static_apu.cpp)
endif()

add_library(rnr_v10_2_scpu STATIC
    runtime/rnr_assets.c
    runtime/rnr_gameplay.c
    runtime/rnr_mods.c
    runtime/rnr_roster.c
    ${cpu_video_sources}
    ${sound_sources}
    ${machine_sources}
    ${V10_2_SMP_SOURCES}
    ${V10_2_SCPU_SOURCES})

target_include_directories(rnr_v10_2_scpu PUBLIC
    "${CMAKE_CURRENT_SOURCE_DIR}/runtime"
    "${CMAKE_CURRENT_SOURCE_DIR}/runtime/v10_2_audio"
    "${CMAKE_CURRENT_SOURCE_DIR}/runtime/v10_2_audio/smp"
    "${CMAKE_CURRENT_SOURCE_DIR}/runtime/v10_2_audio/dsp"
    "${CMAKE_CURRENT_SOURCE_DIR}/generated/current/v10_2/smp")
if(RNR_NATIVE_ONLY)
    target_compile_definitions(rnr_v10_2_scpu PUBLIC RNR_NATIVE_ONLY=1)
else()
    target_include_directories(rnr_v10_2_scpu PUBLIC
        "${CMAKE_CURRENT_SOURCE_DIR}/generated/current/v10_2/scpu"
        "${CMAKE_CURRENT_SOURCE_DIR}/generated/current/v10_2/timing")
endif()

if(NOT RNR_NATIVE_ONLY)
    target_compile_definitions(rnr_v10_2_scpu PRIVATE SC_SMP_AOT=1)
endif()
if(MSVC)
    target_compile_options(rnr_v10_2_scpu PRIVATE /W4 /WX /permissive- /MP)
    set_source_files_properties(
        runtime/v10_2_audio/smp/smp.cpp
        ${V10_2_SMP_SOURCES}
        PROPERTIES COMPILE_OPTIONS "/W0;/O1")
else()
    target_compile_options(rnr_v10_2_scpu PRIVATE -Wall -Wextra -Wpedantic -Werror)
    set_source_files_properties(
        runtime/v10_2_audio/smp/smp.cpp
        ${V10_2_SMP_SOURCES}
        runtime/v10_2_audio/dsp/project_static_dsp.c
        PROPERTIES COMPILE_OPTIONS "-w")
endif()

if(EMSCRIPTEN)
  # The original SMP state uses a nested union and bytewise snapshots.
  set_source_files_properties(runtime/v10_2_audio/sc_static_apu.cpp PROPERTIES
    COMPILE_OPTIONS "-Wno-nested-anon-types;-Wno-nontrivial-memcall")
  add_subdirectory(frontend/web)
  if(RNR_NATIVE_ONLY)
    if(RNR_ROM_AUDIT OR RNR_PHYSICS_CHECK OR NOT RNR_PHYSICS_NATIVE)
      message(FATAL_ERROR "RNR_NATIVE_ONLY requires native physics and cannot run compatibility diagnostics")
    endif()
  elseif(NOT RNR_ROM_AUDIT)
    # Only the generated shard calls have resolved a context to a template.
    # Keep the template bodies, native build and audit dispatcher unchanged.
    set(dispatch_shards ${V10_2_SCPU_SOURCES})
    list(FILTER dispatch_shards INCLUDE REGEX "/js_v10_2_compact_group_.*[.]c$")
    set_property(SOURCE ${dispatch_shards} APPEND PROPERTY COMPILE_DEFINITIONS
      js_v10_2_compact_execute=rnr_dispatch_record)
    target_sources(rnr_v10_2_scpu PRIVATE runtime/rnr_dispatch.c runtime/rnr_audio.cpp)
  endif()
  return()
endif()

enable_testing()
add_executable(test_rnr_content tests/native/test_rnr_content.c runtime/rnr_content.c)
target_include_directories(test_rnr_content PRIVATE runtime)
add_test(NAME rnr_content COMMAND test_rnr_content)

# Exercise the same bridge and title/rollback ABI as the browser, without
# linking the compatibility CPU or sound processor.
add_executable(test_rnr_audio15 tests/native/test_rnr_audio15.c
    runtime/rnr_native_machine.c runtime/rnr_library.c runtime/rnr_audio15.c
    runtime/rnr_score15.c runtime/rnr_mixer15.c frontend/web/rnr_sound.c
    third_party/sha256/sha256.c)
target_include_directories(test_rnr_audio15 PRIVATE runtime frontend/web third_party/sha256)
target_compile_definitions(test_rnr_audio15 PRIVATE RNR_NATIVE_ONLY=1 RNR_LIBRARY=1)
add_test(NAME rnr_audio15 COMMAND test_rnr_audio15)
if(EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/../.local/build/game.rnrlib")
    add_test(NAME rnr_audio15_library COMMAND test_rnr_audio15
        "${CMAKE_CURRENT_SOURCE_DIR}/../.local/build/game.rnrlib")
endif()

# Compile the same series hooks as the browser against the native CPU.
# A private .rnrlib and RNS1 file are optional arguments for manual checks.
add_executable(test_rnr_series tests/native/test_rnr_series.c
    runtime/rnr_series.c runtime/rnr_tour.c runtime/rnr_career.c runtime/rnr_fleet.c runtime/rnr_content.c runtime/rnr_mods.c runtime/rnr_library.c
    runtime/rnr_track.c runtime/rnr_track_pickups.c runtime/rnr_track_roads.c
    runtime/rnr_track_scenery.c)
target_compile_definitions(test_rnr_series PRIVATE RNR_LIBRARY=1)
target_link_libraries(test_rnr_series PRIVATE rnr_v10_2_scpu)
add_test(NAME rnr_series COMMAND test_rnr_series)

add_executable(test_rnr_track_pickups tests/native/test_rnr_track_pickups.c
    runtime/rnr_track_pickups.c runtime/rnr_track_roads.c runtime/rnr_track_scenery.c)
target_include_directories(test_rnr_track_pickups PRIVATE runtime)
add_test(NAME rnr_track_pickups COMMAND test_rnr_track_pickups)

add_executable(test_rnr_dispatch tests/native/test_rnr_dispatch.c runtime/rnr_dispatch.c)
target_compile_definitions(test_rnr_dispatch PRIVATE RNR_LIBRARY=1)
target_link_libraries(test_rnr_dispatch PRIVATE rnr_v10_2_scpu)
add_test(NAME rnr_dispatch COMMAND test_rnr_dispatch)

add_executable(test_rnr_mods tests/native/test_rnr_mods.c)
target_link_libraries(test_rnr_mods PRIVATE rnr_v10_2_scpu)
if(MSVC)
    target_compile_options(test_rnr_mods PRIVATE /W4 /WX /permissive-)
else()
    target_compile_options(test_rnr_mods PRIVATE -Wall -Wextra -Wpedantic -Werror)
endif()
add_test(NAME rnr_mods COMMAND test_rnr_mods)

add_executable(test_rnr_career tests/native/test_rnr_career.c runtime/rnr_career.c runtime/rnr_tour.c)
target_include_directories(test_rnr_career PRIVATE runtime)
add_test(NAME rnr_career COMMAND test_rnr_career)

add_executable(test_rnr_results tests/native/test_rnr_results.c runtime/rnr_results.c
    runtime/rnr_standings.c runtime/rnr_career.c runtime/rnr_tour.c)
target_include_directories(test_rnr_results PRIVATE runtime)
add_test(NAME rnr_results COMMAND test_rnr_results)

add_executable(test_rnr_timeline tests/native/test_rnr_timeline.c runtime/rnr_timeline.c)
target_include_directories(test_rnr_timeline PRIVATE runtime)
add_test(NAME rnr_timeline COMMAND test_rnr_timeline)

foreach(component vehicle pair wall terrain air navigation bot rival lap standings finish pickup damage respawn
                  object_motion object_hit object_life object_spawn opponent)
  add_executable(test_rnr_${component} tests/native/test_rnr_${component}.c runtime/rnr_${component}.c)
  target_include_directories(test_rnr_${component} PRIVATE runtime)
  add_test(NAME rnr_${component} COMMAND test_rnr_${component})
endforeach()

add_executable(test_rnr_callouts tests/native/test_rnr_callouts.c frontend/web/rnr_callouts.c)
target_include_directories(test_rnr_callouts PRIVATE frontend/web)
target_link_libraries(test_rnr_callouts PRIVATE rnr_v10_2_scpu)
add_test(NAME rnr_callouts COMMAND test_rnr_callouts)

add_library(rnr_race_sim STATIC
    runtime/rnr_race.c runtime/rnr_motion10.c runtime/rnr_events10.c runtime/rnr_hook.c
    runtime/rnr_vehicle.c runtime/rnr_air.c runtime/rnr_terrain.c runtime/rnr_bot.c
    runtime/rnr_navigation.c runtime/rnr_opponent.c runtime/rnr_rival.c
    runtime/rnr_wall.c runtime/rnr_pair.c runtime/rnr_damage.c runtime/rnr_pickup.c
    runtime/rnr_respawn.c runtime/rnr_object_hit.c runtime/rnr_object_spawn.c
    runtime/rnr_object_motion.c runtime/rnr_object_life.c runtime/rnr_finish.c
    runtime/rnr_standings.c runtime/rnr_lap.c)
target_include_directories(rnr_race_sim PUBLIC runtime)
foreach(component events10 motion10 race warrior hook)
    add_executable(test_rnr_${component} tests/native/test_rnr_${component}.c)
    target_link_libraries(test_rnr_${component} PRIVATE rnr_race_sim)
    add_test(NAME rnr_${component} COMMAND test_rnr_${component})
endforeach()

# Run the release finish handoff on interrupt boundaries, with diagnostics off.
target_sources(test_rnr_finish PRIVATE frontend/web/rnr_finish_check.c)
target_include_directories(test_rnr_finish PRIVATE frontend/web)
target_compile_definitions(test_rnr_finish PRIVATE RNR_PHYSICS_NATIVE=1)
target_link_libraries(test_rnr_finish PRIVATE rnr_v10_2_scpu)

foreach(component hud light raster)
    add_executable(test_rnr_${component} tests/native/test_rnr_${component}.c frontend/web/rnr_${component}.c)
    target_include_directories(test_rnr_${component} PRIVATE frontend/web)
    add_test(NAME rnr_${component} COMMAND test_rnr_${component})
endforeach()
target_include_directories(test_rnr_hud PRIVATE runtime)
if(UNIX)
    target_link_libraries(test_rnr_light PRIVATE m)
endif()

add_executable(test_v10_2_native tests/native/test_v10_2_native.c)
target_link_libraries(test_v10_2_native PRIVATE rnr_v10_2_scpu)
if(MSVC)
    target_compile_options(test_v10_2_native PRIVATE /W4 /WX /permissive-)
else()
    target_compile_options(test_v10_2_native PRIVATE -Wall -Wextra -Wpedantic -Werror)
endif()
add_test(NAME v10_2_native COMMAND test_v10_2_native)

add_executable(test_v10_2_machine tests/native/test_v10_2_machine.c)
target_link_libraries(test_v10_2_machine PRIVATE rnr_v10_2_scpu)
if(MSVC)
    target_compile_options(test_v10_2_machine PRIVATE /W4 /WX /permissive-)
else()
    target_compile_options(test_v10_2_machine PRIVATE -Wall -Wextra -Wpedantic -Werror)
endif()
add_test(NAME v10_2_machine COMMAND test_v10_2_machine)

add_executable(test_v10_2_ppu tests/native/test_v10_2_ppu.c)
target_link_libraries(test_v10_2_ppu PRIVATE rnr_v10_2_scpu)
if(MSVC)
    target_compile_options(test_v10_2_ppu PRIVATE /W4 /WX /permissive-)
else()
    target_compile_options(test_v10_2_ppu PRIVATE -Wall -Wextra -Wpedantic -Werror)
endif()
add_test(NAME v10_2_ppu COMMAND test_v10_2_ppu)

add_executable(test_v10_2_audio tests/native/test_v10_2_audio.c)
target_link_libraries(test_v10_2_audio PRIVATE rnr_v10_2_scpu)
if(MSVC)
    target_compile_options(test_v10_2_audio PRIVATE /W4 /WX /permissive-)
else()
    target_compile_options(test_v10_2_audio PRIVATE -Wall -Wextra -Wpedantic -Werror)
endif()
add_test(NAME v10_2_audio COMMAND test_v10_2_audio)

add_executable(test_v10_2_static_dsp
    tests/native/test_v10_2_static_dsp.c
    runtime/v10_2_audio/dsp/project_static_dsp.c)
target_include_directories(test_v10_2_static_dsp PRIVATE
    "${CMAKE_CURRENT_SOURCE_DIR}/runtime/v10_2_audio/dsp")
if(MSVC)
    target_compile_options(test_v10_2_static_dsp PRIVATE /W4 /WX /permissive-)
else()
    target_compile_options(test_v10_2_static_dsp PRIVATE -Wall -Wextra -Wpedantic -Werror)
endif()
add_test(NAME v10_2_static_dsp COMMAND test_v10_2_static_dsp)

add_executable(test_rnr_mixer15 tests/native/test_rnr_mixer15.c
    runtime/rnr_mixer15.c runtime/v10_2_audio/dsp/project_static_dsp.c)
target_include_directories(test_rnr_mixer15 PRIVATE runtime)
add_test(NAME rnr_mixer15 COMMAND test_rnr_mixer15)

# Developer-only real-ROM gate. It is intentionally not registered with CTest:
# copyrighted ROM data is host supplied and never enters source or build output.
add_executable(v10_2_real_boot tests/native/v10_2_real_boot.c)
target_link_libraries(v10_2_real_boot PRIVATE rnr_v10_2_scpu)
if(MSVC)
    target_compile_options(v10_2_real_boot PRIVATE /W4 /WX /permissive-)
else()
    target_compile_options(v10_2_real_boot PRIVATE -Wall -Wextra -Wpedantic -Werror)
endif()

option(RNR_BUILD_WINDOWS_FRONTEND "Build the complete Windows launcher" ON)
if(RNR_BUILD_WINDOWS_FRONTEND AND WIN32)
    add_subdirectory(frontend/windows)
endif()
