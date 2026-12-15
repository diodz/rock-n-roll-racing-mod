#ifndef RNR_WALL_H
#define RNR_WALL_H

#include <stdint.h>

/* Contacts 0..15 select the surface normal and side in the handling
   tables. Each pair shares one heading reflection. */
enum { RNR_WALL_CLEAR = 16, RNR_WALL_FALL = 17 };

/* u,v are measured along the two axes of a 192-pixel course cell.
   x,y are the same coordinates oriented around a bend's center. */
unsigned rnr_wall_contact(unsigned tile, uint8_t u, uint8_t v, uint8_t x, uint8_t y,
                          uint8_t height, uint8_t floor_z);
unsigned rnr_wall_arc(uint8_t x, uint8_t y);
int rnr_wall_inner(unsigned tile, uint8_t x, uint8_t y);
/* Junction flag for a car at road height, even in a clear opening. */
unsigned rnr_wall_junction(unsigned tile, uint8_t u, uint8_t v);
unsigned rnr_wall_sector(int8_t vx, int8_t vy);
uint8_t rnr_wall_speed(uint8_t magnitude, uint8_t factor);
int8_t rnr_wall_component(uint8_t speed, int8_t coefficient);

#endif
