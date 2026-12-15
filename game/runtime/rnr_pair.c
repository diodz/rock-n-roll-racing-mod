#include "rnr_pair.h"

/* Subtractions wrap at the width of the original coordinate before
   taking the magnitude. Handle the negative endpoint without overflow. */
static unsigned distance(int a, int b, unsigned range) {
    unsigned d = (unsigned)(a - b) & (range - 1u);
    return d < range / 2 ? d : range - d;
}

RnrPairGate rnr_pair_gate(RnrPairCar a, RnrPairCar b) {
    if (a.cooldown || b.cooldown) return RNR_PAIR_COOLDOWN;
    if (!a.hp) return RNR_PAIR_HP_A;
    if (!b.hp) return RNR_PAIR_HP_B;
    if (!a.laps) return RNR_PAIR_LAPS_A;
    if (!b.laps) return RNR_PAIR_LAPS_B;
    if (distance(a.x, b.x, 65536) >= 14) return RNR_PAIR_X;
    if (distance(a.y, b.y, 65536) >= 7) return RNR_PAIR_Y;
    if (distance(a.z, b.z, 256) >= 4) return RNR_PAIR_Z;
    return RNR_PAIR_CONTACT;
}

unsigned rnr_pair_priority(uint8_t sa, uint8_t sb) {
    return sb >= sa;
}

static int signed_byte(int n) {
    return (int)(((unsigned)n + 128u) & 255u) - 128;
}

static int8_t rebound(int n) {
    int v = signed_byte(n);
    /* The high and low stops are asymmetric, even at exactly +/-64. */
    return (int8_t)(v < -64 ? -66 : v >= 64 ? 62 : v);
}

RnrPairAxis rnr_pair_axis(int8_t va, int8_t vb, uint8_t ma, uint8_t mb) {
    int divisor = (uint8_t)(ma + mb + 1);
    int product = signed_byte(vb - va) * signed_byte(mb - ma);
    int correction = -1;
    if (divisor) {
        /* For a negative product the original divider negates the low
           byte, then subtracts just the borrow from the old high byte.
           Keep that unusual unsigned dividend for unequal masses. */
        int dividend = product < 0 ? (uint16_t)(product - 2 * (uint8_t)product) : product;
        correction = dividend / divisor;
        if (product < 0) correction = -correction;
    }
    return (RnrPairAxis){rebound(vb + correction), rebound(va + correction)};
}

unsigned rnr_pair_severity(int8_t before, int8_t after) {
    int delta = before - after;
    if (delta >= 30 || delta < -30) return 4;
    if (delta >= 8 || delta < -8) return 2;
    return 0;
}

RnrPairHit rnr_pair_hit(uint8_t hp, uint8_t heading, unsigned severity, int protected_car) {
    if (!severity) heading = (uint8_t)((heading + 1) & 31);
    else if (!protected_car) hp = (uint8_t)(hp - severity / 2);
    /* Both damage steps finish before underflow is cleared. */
    return (RnrPairHit){(uint8_t)(hp & 128 ? 0 : hp), heading};
}

static void apply(RnrPairCar *car, int8_t vx, int8_t vy, int protected_car, int nudge) {
    unsigned severity = rnr_pair_severity(car->vx, vx);
    RnrPairHit hit = rnr_pair_hit(car->hp, car->heading, severity, protected_car);
    car->hp = hit.hp;
    car->heading = hit.heading;
    car->vx = (int8_t)(vx + nudge);
    car->vy = (int8_t)(vy - nudge);
    car->cooldown = RNR_PAIR_HOLD;
    car->slip = RNR_PAIR_SLIP;
}

void rnr_pair_resolve(RnrPairCar *a, RnrPairCar *b) {
    if (rnr_pair_gate(*a, *b) != RNR_PAIR_CONTACT) return;
    unsigned priority = rnr_pair_priority(a->speed, b->speed);
    RnrPairAxis x = rnr_pair_axis(a->vx, b->vx, a->mass, b->mass);
    RnrPairAxis y = rnr_pair_axis(a->vy, b->vy, a->mass, b->mass);
    apply(a, x.a, y.a, priority == 0, -RNR_PAIR_NUDGE);
    apply(b, x.b, y.b, priority == 1,  RNR_PAIR_NUDGE);
}
