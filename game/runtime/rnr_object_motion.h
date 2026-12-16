#ifndef RNR_OBJECT_MOTION_H
#define RNR_OBJECT_MOTION_H

#include <stdint.h>

/* Horizontal coordinates are 16.8, their velocities signed 8.8.
   Elevation and its velocity are separate whole-unit words. */
uint32_t rnr_object_coordinate(uint32_t position, uint16_t velocity);
uint16_t rnr_object_track(uint16_t position, uint16_t target, uint16_t velocity, int y_axis);

typedef struct {
    uint16_t height;
    int clamped;
} RnrObjectHeight;

RnrObjectHeight rnr_object_elevate(uint16_t height, uint16_t velocity);
RnrObjectHeight rnr_object_clearance(uint16_t height, uint16_t floor, uint16_t margin);

typedef enum { RNR_OBJECT_AIR, RNR_OBJECT_BOUNCE, RNR_OBJECT_REST } RnrObjectContact;
RnrObjectContact rnr_object_contact(uint16_t height, uint16_t floor, uint16_t bounced);
uint16_t rnr_object_gravity(uint16_t velocity);
uint16_t rnr_object_bounce(uint16_t velocity);

#endif
