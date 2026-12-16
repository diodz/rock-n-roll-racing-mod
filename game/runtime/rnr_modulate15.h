#ifndef RNR_MODULATE15_H
#define RNR_MODULATE15_H

#include "rnr_channel15.h"

/* One tracker channel, in sound clocks. Each returned cost includes the
   original work through that block's return. Branch-dependent time moves
   subsequent writes relative to the mixer's 32-clock sample boundary.
   All pitch and gain arithmetic wraps at the indicated channel width. */
static void tune15(Channel15 *v, const uint8_t *ram) {
    unsigned n = v->note;
    unsigned pitch = ram[0x12c9 + n] | ((unsigned)ram[0x131e + n] << 8);
    v->target = (uint16_t)(pitch + ((pitch * ram[0x38bd + v->sample]) >> 8));
}

/* From the note dispatch to the start of per-tick modulation. The caller
   reads the duration and schedules key-on and key-off for retriggers. */
static unsigned note15(Channel15 *v, const uint8_t *ram, unsigned note,
                       unsigned duration, unsigned readCost) {
    unsigned time = 8 + 21;
    if (!note) {
        time += 4;
    } else {
        time += 53;
        v->noteTarget = (uint8_t)(note + ram[0x3898+v->sample] + v->transpose);
        v->slide = v->slideRate;
        if (v->slide) {
            time += 2;
        } else {
            v->note = v->noteTarget;
            tune15(v, ram);
            time += 13 + 99;
        }
        v->delay = v->vibratoDelay;
        v->swing = v->vibratoPeriod >> 1;
        v->direction = v->vibratoSign;
        v->vibrato = 0;
        time += 15 + 52;
        if (!v->manual) {
            time += 2;
        } else if (v->hold) {
            time += 9;
        } else {
            v->contourOffset = v->contourLoop = 0;
            v->contourClock = v->contourRate;
            time += 27;
        }
        time += 10 + 8;
        if (!v->adsr) {
            time += 14;
        } else if (v->hold) {
            time += 21;
        } else {
            v->stage = v->age = 0;
            v->clock = 1;
            time += 38;
        }
        time += v->legato ? 9 : 27;
    }
    v->duration = (uint8_t)duration;
    v->release = v->releaseAfter ? (uint8_t)(duration - v->releaseAfter) : v->releaseBefore;
    return time + (v->fixed ? 26 : 40 + readCost) + (v->releaseAfter ? 32 : 24);
}

static unsigned pan15(Channel15 *v, uint8_t beat) {
    if (!v->volume) return 23;
    unsigned time;
    unsigned side = (v->volume * v->pan) >> 8;
    if (v->pan < 128) {
        v->left = (uint8_t)(2*side);
        v->right = v->volume;
        time = 86;
    } else {
        v->left = v->volume;
        v->right = (uint8_t)(2*(v->volume-side)-1);
        time = 88;
    }
    if (beat & 15) {
        time += 9;
    } else if (!v->fade) {
        time += 16;
    } else {
        v->volume = (uint8_t)((v->volume * v->fade) >> 8);
        if (v->volume) {
            time += 42;
        } else {
            time += 56;
            v->left = v->right = v->fade = 0;
        }
    }
    /* Pan bounces off the rails, discarding any overshoot. */
    int step = v->panStep < 128 ? v->panStep : (int)v->panStep - 256;
    int pan = v->pan + step;
    if (pan > 255 || pan < 0) {
        v->panStep = (uint8_t)-step;
        v->pan = pan < 0 ? 0 : 255;
        return time + (pan < 0 ? 50 : 52);
    }
    v->pan = (uint8_t)pan;
    return time + (step < 0 ? 31 : 29);
}

static unsigned slide15(Channel15 *v, const uint8_t *ram) {
    unsigned time;
    if (!v->slide) {
        v->note = v->noteTarget;
        time = 20;
    } else {
        if (--v->slide) return 22;
        v->slide = v->slideRate;
        if (v->note == v->noteTarget) return 43;
        if (v->note > v->noteTarget) {
            v->note -= v->slideStep;
            if (v->note < v->noteTarget) {
                v->note = v->noteTarget;
                time = 75;
            } else time = 63;
        } else {
            v->note += v->slideStep;
            if (v->note >= v->noteTarget) {
                v->note = v->noteTarget;
                time = 73;
            } else time = 65;
        }
    }
    tune15(v, ram);
    return time + 12 + 99 + 5;
}

static unsigned vibrato15(Channel15 *v) {
    if (v->delay) {
        --v->delay;
        return 20;
    }
    if (!v->direction) return 22;
    unsigned time;
    if (v->direction & 128) {
        v->vibrato -= v->vibratoDepth ? v->vibratoDepth : 256;
        time = 54;
    } else {
        v->vibrato += v->vibratoDepth;
        time = 51;
    }
    if (--v->swing) return time + 14;
    v->swing = v->vibratoPeriod;
    if (!v->swing) return time + 26;
    v->direction = (uint8_t)-v->direction;
    return time + 39;
}

static unsigned glide15(Channel15 *v) {
    if (!v->glide) {
        v->base = v->target;
        return 51;
    }
    if (v->base == v->target) return 60;
    if (v->base > v->target) {
        v->base -= v->glide;
        if (v->base >= v->target) return 141;
        v->base = v->target;
        return 178;
    }
    v->base += v->glide;
    if (v->base < v->target) return 139;
    v->base = v->target;
    return 172;
}

/* Two score-defined gain contours use an 8-bit offset. A high bit holds
   the last value. The special $80 marker rewinds to the loop point. */
static unsigned contour15(Channel15 *v, const uint8_t *ram) {
    if (!v->manual) return 14;
    unsigned time = 7;
    if (!v->contourClock) {
        time += 8;
    } else if (--v->contourClock) {
        time += 15;
    } else {
        time += 13;
        for (unsigned pass = 0; pass < 2; ++pass) {
            unsigned b = ram[(uint16_t)(v->contour + v->contourOffset++)];
            if (b < 128) {
                v->gain = (uint8_t)b;
                time += 53;
                break;
            }
            if (b != 128) {
                --v->contourOffset;
                time += 61;
                break;
            }
            v->contourOffset = v->contourLoop;
            time += 63;
        }
        v->contourClock = v->contourRate;
        time += 10;
    }
    if (!v->release) return time + 13;
    if (v->release != v->duration) return time + 19;
    if (v->contourLoop) return time + 25;
    time += 18 + 18;
    for (unsigned i = 0; i < 256; ++i) {
        if (ram[(uint16_t)(v->contour + i)] & 128) {
            v->contourOffset = v->contourLoop = (uint8_t)(i+1);
            return time + 27;
        }
        time += 12;
    }
    return time + 5;
}

/* A one-step attack divides zero by zero in the original gain ramp and
   subtracts one from the initial level. Preserve that first sample. */
static uint8_t ramp15(unsigned n, unsigned divisor) {
    if ((n >> 8) < 2*divisor) return (uint8_t)(n / divisor);
    return (uint8_t)(255 - (n - 512*divisor) / (256-divisor));
}

static unsigned envelope15(Channel15 *v) {
    if (v->manual) return 14;
    unsigned time = 7;
    if (!v->duration) {
        time += 8;
    } else if (v->duration != v->release) {
        time += 14;
    } else {
        v->stage = 3;
        v->initial = v->gain;
        v->age = 0;
        time += 35;
    }
    if (--v->clock) return time + 14;
    const uint8_t *e = v->env;
    v->clock = e[0];
    time += 7 + 53 + 5;
    switch (v->stage) {
    case 0:
        if (!e[2]) return time + 50;
        v->gain = (uint8_t)(e[1] + ramp15((uint8_t)(e[3]-e[1]) * v->age, e[2]-1));
        if (++v->age != e[2]) return time + 107;
        v->stage = 1;
        v->age = 0;
        return time + 117;
    case 1: {
        unsigned steps = (uint8_t)(e[4] - v->age - 1);
        if (!steps) {
            v->gain = e[5];
            v->stage = 2;
            v->age = 0;
            return time + 86;
        }
        v->gain = (uint8_t)(e[5] + ramp15((uint8_t)(e[3]-e[5]) * steps, e[4]));
        ++v->age;
        return time + 106;
    }
    case 3: {
        unsigned steps = (uint8_t)(e[6] - v->age - 1);
        if (!steps) {
            v->gain = 0;
            v->stage = 4;
            return time + 68;
        }
        v->gain = ramp15(v->initial * steps, e[6]);
        ++v->age;
        return time + 91;
    }
    default:
        return time + 5;
    }
}

static unsigned modulate15(Channel15 *v, const uint8_t *ram, uint8_t beat) {
    /* Includes the seven calls, inactive pitch alternation, final pitch
       assembly and the branch to the next host command poll. */
    unsigned time = 56 + 14 + 52;
    time += pan15(v, beat);
    time += slide15(v, ram);
    time += vibrato15(v);
    time += glide15(v);
    time += contour15(v, ram);
    time += envelope15(v);
    v->pitch = (uint16_t)(v->base + v->vibrato + v->detune);
    return time;
}
#endif
