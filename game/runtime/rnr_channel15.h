#ifndef RNR_CHANNEL15_H
#define RNR_CHANNEL15_H
#include <stdint.h>

typedef struct {
    uint16_t cursor, pitch, base, target, vibrato, contour;
    uint8_t stack[16], used, slot, priority, active, output;
    uint8_t left, right, sample, gain, volume, pan, panStep, fade;
    uint8_t duration, fixed, transpose, legato, detune, releaseAfter, releaseBefore, release;
    uint8_t vibratoDelay, vibratoPeriod, vibratoDepth, vibratoSign, delay, swing, direction;
    uint8_t glide, slideStep, slideRate, slide, note, noteTarget;
    uint8_t env[7], manual, adsr, hold, stage, age, clock, initial;
    uint8_t contourRate, contourClock, contourOffset, contourLoop;
} Channel15;
#endif
