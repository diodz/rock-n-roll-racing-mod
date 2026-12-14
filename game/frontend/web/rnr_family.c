/* Separate translation unit so that the private target's OBJECT_DEPENDS
   cannot pull a cartridge into a family build, even in a shared build tree. */
#ifndef RNR_FAMILY
#error "Build with the rnr_family target"
#endif
#include "rnr_web.c"
