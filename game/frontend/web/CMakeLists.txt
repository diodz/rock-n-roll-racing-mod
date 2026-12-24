# The second target must also build on machines without a cartridge. Keep the
# dependency on the private source instead of sharing an object with #embed.
function(rnr_browser target main)
  add_executable(${target} ${main} rnr_session.c ../../runtime/rnr_career.c ../../runtime/rnr_tour.c
    rnr_views.c rnr_raster.c rnr_hud.c rnr_light.c rnr_chile.c
    ../windows/rnr_app_core.c ../../third_party/sha256/sha256.c)
  set_property(TARGET ${target} PROPERTY C_STANDARD 23)
  target_include_directories(${target} PRIVATE ../windows ../../third_party/sha256)
  target_link_libraries(${target} PRIVATE rnr_v10_2_scpu)
  target_link_options(${target} PRIVATE
    --no-entry --emit-symbol-map -O3 -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createRacer
    -sENVIRONMENT=web,worker,node -sSTACK_SIZE=2097152 -sINITIAL_MEMORY=33554432
    -sINCOMING_MODULE_JS_API=wasmBinary,printErr,onAbort
    -sEXPORTED_RUNTIME_METHODS=HEAPU8,HEAP16,UTF8ToString,FS
    -sEXPORTED_FUNCTIONS=_malloc,_free)
  set_target_properties(${target} PROPERTIES OUTPUT_NAME rnr SUFFIX ".js")
endfunction()

option(RNR_PRIVATE_LAPTOP "Enable the private embedded laptop target" OFF)
# Share one short, optional spoken lead-in between all drivers and both builds.
set(comeback_clip "${CMAKE_CURRENT_SOURCE_DIR}/../../content/comeback-spin.brr")
if(EXISTS "${comeback_clip}")
  set_property(SOURCE rnr_callouts.c APPEND PROPERTY OBJECT_DEPENDS "${comeback_clip}")
  set_property(SOURCE rnr_callouts.c APPEND PROPERTY COMPILE_DEFINITIONS RNR_COMEBACK_CLIP=1)
endif()
if(RNR_PRIVATE_LAPTOP OR NOT RNR_NATIVE_ONLY)
  rnr_browser(rnr rnr_web.c)
  set_property(SOURCE rnr_web.c APPEND PROPERTY OBJECT_DEPENDS
    "${CMAKE_CURRENT_SOURCE_DIR}/../../../.local/build/game.rnrlib")
endif()

rnr_browser(rnr_family rnr_family.c)
target_sources(rnr_family PRIVATE rnr_rollback.c ../../runtime/rnr_timeline.c)
target_compile_definitions(rnr_family PRIVATE RNR_FAMILY=1)

# scripts/web.py keeps each diagnostic in its own local build directory.
# Never stage an experimental build as a private or family release.
option(RNR_ROM_AUDIT "Record cartridge access masks in an offline family build" OFF)
option(RNR_PHYSICS_CHECK "Compare native race decisions in an offline Family build" OFF)
option(RNR_PHYSICS_NATIVE "Use native vehicle, opponent and race progress decisions in browser builds" ON)
if(RNR_PHYSICS_CHECK AND RNR_ROM_AUDIT)
  message(FATAL_ERROR "The physics check requires the library engine")
endif()
if(RNR_ROM_AUDIT)
  target_compile_definitions(rnr_v10_2_scpu PRIVATE RNR_ROM_AUDIT=1)
  target_compile_definitions(rnr_family PRIVATE RNR_ROM_AUDIT=1)
  target_sources(rnr_family PRIVATE rnr_rom_audit.c)
else()
  if(RNR_PHYSICS_CHECK OR RNR_PHYSICS_NATIVE)
    if(RNR_PHYSICS_CHECK)
      target_compile_definitions(rnr_family PRIVATE RNR_PHYSICS_CHECK=1)
      target_compile_definitions(rnr_v10_2_scpu PRIVATE RNR_PHYSICS_CHECK=1)
      if(RNR_PHYSICS_NATIVE)
        # Exercise the real browser scheduler against individual CPU steps.
        # The test has no game data, UI or dependency on a private import.
        add_executable(test_rnr_object_span EXCLUDE_FROM_ALL
          ../../tests/native/test_rnr_object_span.c ../../runtime/rnr_object_motion.c)
        target_link_libraries(test_rnr_object_span PRIVATE rnr_v10_2_scpu)
        target_compile_definitions(test_rnr_object_span PRIVATE
          RNR_PHYSICS_CHECK=1 RNR_PHYSICS_NATIVE=1 SC_SMP_AOT=1)
        target_compile_options(test_rnr_object_span PRIVATE -flto)
        target_link_options(test_rnr_object_span PRIVATE -flto -sENVIRONMENT=node
          -sSTACK_SIZE=2097152 -sINITIAL_MEMORY=33554432)
        set_target_properties(test_rnr_object_span PROPERTIES SUFFIX ".js")
      endif()
    endif()
    set(race_targets rnr_family)
    if(TARGET rnr AND NOT RNR_PHYSICS_CHECK)
      list(APPEND race_targets rnr)
    endif()
    foreach(target IN LISTS race_targets)
      target_sources(${target} PRIVATE
        rnr_pickup_check.c rnr_damage_check.c rnr_respawn_check.c
        ../../runtime/rnr_pickup.c ../../runtime/rnr_damage.c ../../runtime/rnr_respawn.c
        rnr_object_motion_check.c rnr_object_hit_check.c rnr_object_life_check.c
        ../../runtime/rnr_object_motion.c ../../runtime/rnr_object_hit.c ../../runtime/rnr_object_life.c
        rnr_object_spawn_check.c ../../runtime/rnr_object_spawn.c
        rnr_physics_check.c rnr_contact.c
        rnr_elevation.c rnr_navigation_check.c rnr_bot_check.c rnr_rival_check.c
        rnr_lap_check.c rnr_standings_check.c rnr_finish_check.c
        ../../runtime/rnr_lap.c ../../runtime/rnr_standings.c ../../runtime/rnr_finish.c
        ../../runtime/rnr_terrain.c ../../runtime/rnr_air.c
        ../../runtime/rnr_navigation.c ../../runtime/rnr_bot.c ../../runtime/rnr_rival.c
        ../../runtime/rnr_vehicle.c ../../runtime/rnr_pair.c ../../runtime/rnr_wall.c
        rnr_opponent_driver.c ../../runtime/rnr_opponent.c)
      if(RNR_PHYSICS_NATIVE)
        target_compile_definitions(${target} PRIVATE RNR_PHYSICS_NATIVE=1 RNR_INDEPENDENT=1)
        target_include_directories(${target} PRIVATE ${CMAKE_CURRENT_SOURCE_DIR})
        target_sources(${target} PRIVATE rnr_grid10.c rnr_race_view.c rnr_race_host.c rnr_callouts.c
          rnr_opening.c rnr_opening_art.c
          rnr_flow.c rnr_grid12.c rnr_map12.c rnr_sprite12.c rnr_intro12.c
          rnr_options.c rnr_password.c rnr_versus.c rnr_versus_art.c rnr_sound.c
          rnr_driver_menu.c rnr_driver_art.c
          rnr_shop.c rnr_shop_art.c rnr_garage_art.c rnr_parts_art.c
          rnr_podium.c rnr_results_art.c rnr_prizes.c rnr_wheel.c ../../runtime/rnr_results.c
          rnr_review.c rnr_review_art.c
          ../../runtime/rnr_race.c ../../runtime/rnr_events10.c ../../runtime/rnr_motion10.c
          ../../runtime/rnr_hook.c)
      endif()
    endforeach()
    if(RNR_PHYSICS_NATIVE)
      target_compile_definitions(rnr_v10_2_scpu PRIVATE RNR_PHYSICS_NATIVE=1)
    endif()
  endif()
  target_compile_options(rnr_v10_2_scpu PRIVATE -flto)
  foreach(target rnr rnr_family)
    if(TARGET ${target})
      target_compile_options(${target} PRIVATE -flto)
      target_link_options(${target} PRIVATE -flto)
    endif()
  endforeach()
  target_compile_definitions(rnr_v10_2_scpu PUBLIC RNR_LIBRARY=1)
  target_sources(rnr_v10_2_scpu PRIVATE
    ../../runtime/rnr_library.c ../../runtime/rnr_track.c
    ../../runtime/rnr_track_roads.c ../../runtime/rnr_track_scenery.c
    ../../runtime/rnr_track_pickups.c ../../runtime/rnr_content.c ../../runtime/rnr_series.c ../../runtime/rnr_fleet.c)
endif()
target_link_options(rnr_family PRIVATE -sABORTING_MALLOC=0)
set_target_properties(rnr_family PROPERTIES RUNTIME_OUTPUT_DIRECTORY "${CMAKE_CURRENT_BINARY_DIR}/family")
if(NOT RNR_NATIVE_ONLY)
  set_property(TARGET rnr_family PROPERTY EXCLUDE_FROM_ALL TRUE)
endif()
