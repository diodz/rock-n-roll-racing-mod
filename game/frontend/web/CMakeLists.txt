add_executable(rnr rnr_web.c ../windows/rnr_app_core.c ../../third_party/sha256/sha256.c)
set_property(TARGET rnr PROPERTY C_STANDARD 23)
set_property(SOURCE rnr_web.c APPEND PROPERTY OBJECT_DEPENDS
  "${CMAKE_CURRENT_SOURCE_DIR}/../../../.local/rom/Rock n' Roll Racing (USA).sfc")
target_include_directories(rnr PRIVATE ../windows ../../third_party/sha256)
target_link_libraries(rnr PRIVATE rnr_v10_2_scpu)
target_link_options(rnr PRIVATE
  --no-entry --emit-symbol-map -O3 -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createRacer
  -sENVIRONMENT=web,worker,node -sSTACK_SIZE=2097152 -sINITIAL_MEMORY=33554432
  -sINCOMING_MODULE_JS_API=wasmBinary,printErr,onAbort
  -sEXPORTED_RUNTIME_METHODS=HEAPU8,HEAP16,UTF8ToString,FS
  -sEXPORTED_FUNCTIONS=_malloc,_free)
set_target_properties(rnr PROPERTIES SUFFIX ".js")
