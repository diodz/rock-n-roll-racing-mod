#include "rnr_vehicle.h"

RnrLanding rnr_vehicle_landing(uint8_t height, uint8_t floor_z, uint8_t previous,
                               uint8_t current, uint8_t threshold, uint8_t tile) {
    if ((uint8_t)(height - floor_z) < 240) return RNR_AIR;
    unsigned delta = (uint8_t)(previous - current);
    if (delta < threshold) return RNR_SOFT;
    if (delta >= 224) return RNR_RISING;
    return tile == 23 ? RNR_PAD : RNR_HARD;
}

int8_t rnr_vehicle_dampen(int8_t component) {
    /* A half plus a quarter, each rounded down independently. */
    int negative = component < 0;
    return (int8_t)((component - negative) / 2 + (component - 3*negative) / 4);
}

/* Make wrap and sign extension explicit. No floating point, signed
   overflows or implementation-defined right shifts of negative values. */
static int signed_bits(int n, unsigned bits) {
    unsigned half = 1u << (bits - 1);
    return (int)(((unsigned)n + half) & (2u * half - 1u)) - (int)half;
}

static int clamp(int value, int limit) {
    return value < -limit ? -limit : value > limit ? limit : value;
}

static int carry(uint8_t *phase, unsigned rate) {
    unsigned sum = *phase + rate;
    *phase = (uint8_t)sum;
    return sum >= 256;
}

uint8_t rnr_vehicle_limit(unsigned base, int adjustment, unsigned percent) {
    unsigned limit = (uint8_t)(base + adjustment);
    if (percent && percent != 100 && limit && limit <= 48) {
        limit = (limit * percent + 50) / 100;
        if (limit > 48) limit = 48;
    }
    return (uint8_t)limit;
}

void rnr_vehicle_steer(RnrVehicle *car, RnrDriveInput input, int airborne) {
    if (!car->speed || car->slip || airborne) return;
    unsigned heading = car->heading;
    if (input.automatic) {
        unsigned distance = (input.target_heading - heading) & 31u;
        if (!distance) return;
        heading += distance < 16 ? 1u : 31u;
    } else {
        if (!input.left && !input.right) {
            car->turn_phase = 255;
            return;
        }
        if (!carry(&car->turn_phase, input.sharp ? 255 : 128)) return;
        /* Manual steering skips the second heading of each group of four. */
        unsigned step = input.right ? 1u : 31u;
        heading += step;
        if ((heading & 3u) == 1) heading += step;
    }
    car->heading = (uint8_t)(heading & 31u);
}

/* Sixteen directions with two heading steps per direction. The quarter
   wave is round(256 * sin(i * pi / 8)). */
int rnr_vehicle_sine(unsigned i) {
    static const int quarter[] = {0, 98, 181, 237, 256};
    unsigned k = i & 7u;
    int value = quarter[k <= 4 ? k : 8 - k];
    return (i & 8u) ? -value : value;
}

static int8_t project(int a, int b) {
    /* The carry from adding the two 16-bit products participates in
       rounding. Dropping it changes the result at certain diagonals. */
    unsigned sum = (uint16_t)a + (uint16_t)b;
    return (int8_t)signed_bits((int)((sum + 128 + (sum >> 16)) >> 8), 8);
}

/* Rotate the flight path and nose together by one of 16 directions.
   Steering alone must not add thrust or discard hook momentum. */
void rnr_vehicle_air_turn(RnrVehicle *car, int left) {
    int s = left ? 98 : -98, x = car->vx, y = car->vy;
    car->heading = (car->heading + (left ? 2 : 30)) & 31;
    car->vx = (int8_t)clamp((237*x+s*y)/256,127);
    car->vy = (int8_t)clamp((237*y-s*x)/256,127);
}

static void slope(RnrVehicle *car, RnrHandling road) {
    if (!road.incline) return;
    if ((road.incline % 2) && !carry(&car->slope_phase, road.road_level < 4 ? 64 : 128)) return;
    int factor = road.incline < 0 ? 1 : -1;
    if (road.road_level >= 8) factor *= 2;
    car->vx = (int8_t)signed_bits(car->vx + factor * road.slope_x, 8);
    car->vy = (int8_t)signed_bits(car->vy + factor * road.slope_y, 8);
}

static int8_t capped(int value, unsigned limit) {
    int v = signed_bits(value, 8);
    return (int8_t)(limit ? clamp(v, (int)limit) : v);
}

static unsigned boost_limit(RnrHandling road) {
    unsigned limit = road.base_speed + (road.boost < 5 ? road.boost : 5);
    return limit > 48 ? 48 : limit;
}

int rnr_vehicle_drive(RnrVehicle *car, RnrDriveInput input, RnrHandling road) {
    if (road.disabled) return 0;
    if (car->slip) {
        --car->slip;
        road.grip = 10;
        road.drag = -1;
    }
    if (!road.airborne) slope(car, road);

    unsigned angle = car->heading >> 1;
    int s = rnr_vehicle_sine(angle), c = rnr_vehicle_sine(angle + 4);
    int forward = project(car->vx * c, -car->vy * s);
    car->speed = (int8_t)forward;
    if (!road.airborne && (road.inhibit_grip || !carry(&car->grip_phase, road.grip))) return 0;

    int side = project(car->vx * s, car->vy * c);
    /* $80:8E17 tests lateral speed before tire damping. */
    int skid = !road.airborne && (side <= -25 || side >= 25);
    unsigned limit = road.limit;
    if (road.airborne) {
        limit = 48;
        /* Add forward thrust without changing lateral drift or
           braking away existing momentum as Nitro tapers. */
        if (road.air_thrust && road.boost) {
            int target = (int)boost_limit(road);
            if (forward < target) forward = forward + 12 < target ? forward + 12 : target;
        }
    } else {
        if (side > -5 && side < 5) side = 0;
        else side += side < 0 ? road.damping : -road.damping;

        int slow = forward > -5 && forward < 5;
        if (road.boost) {
            limit = boost_limit(road);
            forward += 12;
        } else if (input.brake || input.throttle) {
            if (carry(&car->power_phase, road.acceleration)) {
                if (!input.brake) forward += 3;
                else if (slow) forward = 0;
                else forward += forward < 0 ? 6 : -6;
            }
        } else {
            if (road.incline) return skid;
            if (slow) forward = 0;
            else forward += forward < 0 ? -road.drag : road.drag;
        }
    }
    forward = capped(forward, limit);
    side = capped(side, limit);
    car->speed = (int8_t)forward;
    car->vx = project(forward * c, side * s);
    car->vy = project(-forward * s, side * c);
    return skid;
}

static int8_t recovery_speed(int delta, int radius) {
    /* In Y, exactly -8 is still near the target but +8 is far. */
    return (int8_t)(delta < -radius ? -64 : delta >= radius ? 64 : 4 * delta);
}

int rnr_vehicle_recover(RnrVehicle *car, int16_t target_x, int16_t target_y) {
    int dx = signed_bits(target_x - (int)(((uint32_t)car->x >> 8) & 65535u), 16);
    int dy = signed_bits(target_y - (int)(((uint32_t)car->y >> 8) & 65535u), 16);
    car->vx = recovery_speed(dx, 16);
    car->vy = recovery_speed(dy, 8);
    return !dx && !dy;
}

void rnr_vehicle_integrate(RnrVehicle *car) {
    car->x = signed_bits(car->x + clamp(car->vx * 64, 4096), 24);
    car->y = signed_bits(car->y + car->vy * 32, 24);
}
