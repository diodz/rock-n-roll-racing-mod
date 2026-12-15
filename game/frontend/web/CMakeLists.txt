# The second target must also build on machines without a cartridge. Keep the
# dependency on the private source instead of sharing an object with #embed.
function(rnr_browser target main)
  add_executable(${target} ${main} rnr_session.c ../../runtime/rnr_career.c ../../runtime/rnr_tour.c
    rnr_views.c rnr_raster.c rnr_hud.c rnr_light.c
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

rnr_browser(rnr rnr_web.c)
set_property(SOURCE rnr_web.c APPEND PROPERTY OBJECT_DEPENDS
  "${CMAKE_CURRENT_SOURCE_DIR}/../../../.local/build/game.rnrlib")

rnr_browser(rnr_family rnr_family.c)
target_sources(rnr_family PRIVATE rnr_rollback.c ../../runtime/rnr_timeline.c)
target_compile_definitions(rnr_family PRIVATE RNR_FAMILY=1)

# scripts/web.py keeps each diagnostic in its own local build directory.
# Never stage an experimental build as a private or family release.
option(RNR_ROM_AUDIT "Record cartridge access masks in an offline family build" OFF)
option(RNR_PHYSICS_CHECK "Compare native vehicle motion in an offline family build" OFF)
option(RNR_PHYSICS_NATIVE "Use native vehicle movement and contacts in Family" ON)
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
    endif()
    target_sources(rnr_family PRIVATE rnr_physics_check.c rnr_contact.c
      rnr_elevation.c rnr_navigation_check.c rnr_bot_check.c rnr_rival_check.c
      ../../runtime/rnr_terrain.c ../../runtime/rnr_air.c
      ../../runtime/rnr_navigation.c ../../runtime/rnr_bot.c ../../runtime/rnr_rival.c
      ../../runtime/rnr_vehicle.c ../../runtime/rnr_pair.c ../../runtime/rnr_wall.c)
    if(RNR_PHYSICS_NATIVE)
      target_compile_definitions(rnr_family PRIVATE RNR_PHYSICS_NATIVE=1)
      target_compile_definitions(rnr_v10_2_scpu PRIVATE RNR_PHYSICS_NATIVE=1)
    endif()
  endif()
  target_compile_options(rnr_v10_2_scpu PRIVATE -flto)
  foreach(target rnr rnr_family)
    target_compile_options(${target} PRIVATE -flto)
    target_link_options(${target} PRIVATE -flto)
  endforeach()
  target_compile_definitions(rnr_v10_2_scpu PUBLIC RNR_LIBRARY=1)
  target_sources(rnr_v10_2_scpu PRIVATE
    ../../runtime/rnr_library.c ../../runtime/rnr_track.c
    ../../runtime/rnr_track_roads.c ../../runtime/rnr_track_scenery.c
    ../../runtime/rnr_track_pickups.c ../../runtime/rnr_content.c ../../runtime/rnr_series.c ../../runtime/rnr_fleet.c)
endif()
target_link_options(rnr_family PRIVATE -sABORTING_MALLOC=0)
set_target_properties(rnr_family PROPERTIES
  RUNTIME_OUTPUT_DIRECTORY "${CMAKE_CURRENT_BINARY_DIR}/family" EXCLUDE_FROM_ALL TRUE)
