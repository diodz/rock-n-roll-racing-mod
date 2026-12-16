#include "rnr_opponent.h"

/* Work entirely in course coordinates. In this frame roads are horizontal
   or vertical, so the same planner handles both directions and orientations. */
typedef struct { int u, v; } Vector;
enum { SIZE = 192, CENTER = 92, NONE = 255 };
enum { BALANCED, CAUTIOUS, AGGRESSIVE };

static int clamp(int n, int lo, int hi) {
    return n < lo ? lo : n > hi ? hi : n;
}

static int magnitude(int n) { return n < 0 ? -n : n; }

static int dot(Vector a, Vector b) { return a.u*b.u + a.v*b.v; }

static Vector axis(int step) {
    return (Vector){(step == 1) - (step == -1), (step == 8) - (step == -8)};
}

static int neighbor(int cell, int other) {
    return cell >= 0 && cell < 64 && other >= 0 && other < 64 &&
           magnitude(other%8 - cell%8) + magnitude(other/8 - cell/8) == 1;
}

static int tile(const RnrOpponentInput *in, int cell) {
    return cell < 0 || cell >= 64 ? 23 : in->tiles[16*cell];
}

static int branch(int shape) { return shape >= 12 && shape <= 20; }

static int route(const RnrOpponentInput *in, int previous, int current) {
    int shape = tile(in,current);
    if (branch(shape) || shape == 23) {
        /* One square can occur twice in a lap. Prefer the lane opposite
           the entrance if it continues away from us. At a T that ends
           here, the course exit table selects the joining lane instead.
           Jump gaps have no entry in that table. */
        int through = 2*current - previous;
        if (neighbor(current,through) && tile(in,through) != 23 &&
            in->exits[through] != current) return through;
    }
    int next = in->exits[current];
    return neighbor(current,next) ? next : NONE;
}

static int recover_route(const RnrOpponentInput *in, RnrOpponentCar car, int fallback) {
    /* A spin or tow can put the car back into a crossing without a usable
       entrance. Follow outgoing lanes to the next uncredited marker. Never
       treat an empty square as a shortcut between adjacent straights. */
    if (!in->markers || car.checkpoint >= 15 || in->markers[car.checkpoint] >= 64)
        return fallback;
    int goal = in->markers[car.checkpoint];
    static const int steps[] = {-8,-1,1,8};
    for (unsigned k = 0; k < 4; ++k) {
        int first = car.cell + steps[k];
        if (!neighbor(car.cell,first) || tile(in,first) == 23 || in->exits[first] == car.cell)
            continue;
        int prev = car.cell, cell = first;
        for (unsigned n = 0; n < 8 && cell < 64 && cell != car.cell; ++n) {
            if (cell == goal) return first;
            int next = route(in,prev,cell);
            prev = cell;
            cell = next;
        }
    }
    return fallback;
}

static Vector velocity(RnrOpponentCar car) {
    /* Four times the travel per update along each road axis. */
    return (Vector){car.vx + car.vy, car.vy - car.vx};
}

/* Snap to one of sixteen travel directions. Each occupies two adjacent
   steering states. Inside each octant compare to tan(11.25°, 33.75°). */
static int direction(Vector v) {
    int u = magnitude(v.u), w = magnitude(v.v);
    int major = u > w ? u : w, minor = u > w ? w : u;
    int sector = (minor*256 > major*51) + (minor*256 > major*171);
    if (w > u) sector = 4-sector;
    if (v.u < 0) sector = 8-sector;
    if (v.v < 0) sector = -sector;
    return (int)((unsigned)(28 - 2*sector) & 31u);
}

/* Each straight has up to one marked patch, in one of three strips
   across the road. Leave room for the wheels and a steering correction. */
static int hazard_lane(const RnrOpponentInput *in, int cell) {
    const uint8_t *road = in->tiles + 16*cell;
    unsigned strip = road[14];
    if (!strip || strip > 3 || !road[15]) return 0;
    static const int horizontal[3] = {60,124,96};
    static const int vertical[3] = {100,122,72};
    if (road[0] == 4) return horizontal[strip-1];
    if (road[0] == 5) return vertical[strip-1];
    return 0;
}

static int lane(const RnrOpponentInput *in, Vector forward, Vector side, int style,
                int skill, RnrOpponentOutput *out) {
    RnrOpponentCar self = in->cars[in->seat];
    int nearest = 120 + 20*skill, offset = 0;
    uint8_t free_speed = out->target_speed;
    for (unsigned j = 0; j < 4; ++j) {
        RnrOpponentCar other = in->cars[j];
        if (j == in->seat || !other.hp || !other.laps || other.cell >= 64 || other.air) continue;
        Vector delta = {
            SIZE * (other.cell%8 - self.cell%8) + other.u - self.u,
            SIZE * (other.cell/8 - self.cell/8) + other.v - self.v
        };
        int along = dot(delta,forward), across = dot(delta,side);
        if (along < -8 || along >= nearest || magnitude(across) > 48) continue;
        int lead = dot(velocity(other),forward);
        int closing = dot(velocity(self),forward) - lead;
        if (closing <= 0 && along > 55) continue;
        /* A nearer rival replaces the entire decision, including any
           braking for a more distant car encountered earlier in the scan. */
        nearest = along;
        out->target_speed = free_speed;
        int lateral = dot((Vector){other.u-CENTER,other.v-CENTER},side);
        int predicted = lateral + dot(velocity(other),side)/2;
        /* Move toward the wider lane. Break a dead-center tie per seat
           so two cars approaching a pack need not choose the same gap. */
        int sign = predicted ? (predicted > 0 ? -1 : 1) : (in->seat & 1 ? -1 : 1);
        offset = sign * (style == CAUTIOUS ? 37 : style == AGGRESSIVE ? 30 : 34);
        out->passing = lead >= 0 && closing > 0;
        out->avoiding = 1;
        if (along < (style == CAUTIOUS ? 72 : 44) && magnitude(across) < 23 &&
            closing > (style == AGGRESSIVE ? 24 : 12)) {
            int limit = clamp(other.speed + 5,18,40);
            if (out->target_speed > limit) out->target_speed = (uint8_t)limit;
        }
    }
    return offset;
}

RnrOpponentOutput rnr_opponent_plan(const RnrOpponentInput *in) {
    RnrOpponentOutput out = {0};
    if (!in || !in->tiles || !in->exits || in->seat >= 4 ||
        !in->preset || in->preset > 9) return out;
    RnrOpponentCar car = in->cars[in->seat];
    if (car.cell >= 64 || !car.hp || !car.laps) return out;
    int style = BALANCED + (in->preset-1)/3, skill = (in->preset-1)%3;
    int cell = car.cell, previous = car.previous, shape = tile(in,cell);
    int next = route(in,previous,cell);
    if (branch(shape) && (!neighbor(previous,cell) || car.elapsed >= 120))
        next = recover_route(in,car,next);
    if (next == NONE && neighbor(cell,car.next)) next = car.next;
    if (next == NONE) return out;
    int after = route(in,cell,next);
    int step = next-cell;
    int bend = neighbor(previous,cell) && step != cell-previous;
    int upcoming = after != NONE && after-next != step;
    int gap = shape == 23 || tile(in,next) == 23;
    Vector forward = axis(step), side = {-forward.v,forward.u};
    Vector pos = {car.u-CENTER,car.v-CENTER};
    int remaining = (step > 0 ? SIZE-CENTER : CENTER) - dot(pos,forward);
    int error = dot(pos,side), slide = dot(velocity(car),side);
    int pace = style == CAUTIOUS ? -3 : style == AGGRESSIVE ? 2 : 0;
    out.active = 1;
    int braking = clamp(car.speed * 3 + (style == CAUTIOUS ? 16 : 0),48,130);
    out.corner = (uint8_t)(bend || (upcoming && remaining < braking));
    int limit = out.corner ? 24 + skill*4 + pace : 32 + skill*6 + pace;
    if (gap) limit = 48;
    out.target_speed = (uint8_t)limit;
    int offset = 0;
    if (!gap && !bend && !car.air && !car.slip && !branch(shape)) {
        if (!upcoming || remaining > 96)
            offset = lane(in,forward,side,style,skill,&out);
        int safe = hazard_lane(in,cell);
        if (!safe && remaining < 60 + 30*skill) safe = hazard_lane(in,next);
        if (safe && (!out.avoiding || !out.passing)) {
            offset = (safe - CENTER) * (side.u + side.v);
            out.avoiding = 1;
        }
    }

    /* Aim across the exit line, compensating for lateral momentum. The
       more experienced drivers react to drift earlier. */
    int look = bend ? clamp(remaining,45,105) : 90;
    int lateral = clamp(offset - error - slide*(2+skill)/8,-110,110);
    if (!bend && magnitude(lateral) <= 12) lateral = 0;
    Vector aim = {forward.u*look + side.u*lateral,forward.v*look + side.v*lateral};
    int heading = direction(aim);
    int turn = (heading - car.heading + 48)%32 - 16;
    out.heading = (uint8_t)heading;
    out.left = turn < 0;
    out.right = turn > 0;
    out.throttle = car.speed < out.target_speed;
    out.brake = car.speed > out.target_speed + (out.corner ? 2 : 5);
    return out;
}
