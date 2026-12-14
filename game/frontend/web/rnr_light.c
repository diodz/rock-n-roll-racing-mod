#include "rnr_light.h"
#include <math.h>
#include <string.h>

/* Only drawn frames advance this per-camera history. It never enters a
   snapshot, a network packet or the simulation's state hash. */
enum { SHADOW, BRAKE, BOOST, HIT, SPARK, DIM_SPARK, SMOKE, EXHAUST, DUST };
static const float daylight[6][3] = {
    {1.025f,1.025f,.98f}, {1.055f,.99f,.966f}, {.97f,1.045f,1.007f},
    {1.04f,1.015f,.963f}, {.967f,1.018f,1.057f}, {1.064f,.978f,.965f}
};

typedef struct {
    double x, y, dx, dy, speed;
    unsigned frame, brake_until, hit_until;
    int hp, valid;
} Vehicle;

typedef struct {
    double x, y, vx, vy;
    unsigned birth, life;
    int kind;
} Particle;

typedef struct {
    unsigned frame;
    int valid, planet, track, count;
    Vehicle cars[4];
    /* At most 11 sparks, one smoke puff and one dust trail per car can be
       added before expired particles and the oldest excess are discarded. */
    Particle particles[RNR_LIGHT_PARTICLES + 4 * (11 + 2)];
} Camera;

static Camera cameras[4];

void rnr_light_reset(void) {
    memset(cameras, 0, sizeof cameras);
}

static void draw(float **out, int kind, double x, double y, double w, double h, double alpha) {
    float *p = *out;
    p[0] = (float)kind;
    p[1] = (float)x; p[2] = (float)y;
    p[3] = (float)w; p[4] = (float)h;
    p[5] = (float)alpha;
    *out += 6;
}

static void emit(Camera *camera, int kind, double x, double y, double vx, double vy, unsigned life) {
    camera->particles[camera->count++] = (Particle){x, y, vx, vy, camera->frame, life, kind};
}

static void trails(Camera *camera, float **out, int left, int top) {
    Particle *list = camera->particles;
    int alive = 0;
    for (int i = 0; i < camera->count; ++i) {
        if (camera->frame - list[i].birth < list[i].life) list[alive++] = list[i];
    }
    if (alive > RNR_LIGHT_PARTICLES) {
        memmove(list, list + alive - RNR_LIGHT_PARTICLES, RNR_LIGHT_PARTICLES * sizeof *list);
        alive = RNR_LIGHT_PARTICLES;
    }
    camera->count = alive;
    for (int i = 0; i < alive; ++i) {
        const Particle *p = &list[i];
        const unsigned age = camera->frame - p->birth;
        const int spark = p->kind == SPARK || p->kind == DIM_SPARK;
        const double size = spark ? 1 : .5 + (age / 4) * .5;
        const double x = p->x + p->vx * age - left;
        const double y = p->y + p->vy * age + (spark ? .06 * age * age : 0) - top;
        const double fade = 1 - (double)age / p->life;
        /* Align to the same half pixels as the 2x effects canvas. */
        draw(out, p->kind, floor(x*2+.5)/2, floor(y*2+.5)/2,
             size, size, fade * (spark ? .87 : .5));
    }
}

int rnr_light_prepare(float *out, int seat, int frame, int flags,
                      int planet, int track, int left, int top, int count,
                      const int32_t *cars) {
    if ((unsigned)seat >= 4) return 0;
    Camera *camera = &cameras[seat];
    if (!(flags & RNR_LIGHT_ON)) {
        camera->valid = 0;
        return 0;
    }
    if (!out || frame < 0 || (unsigned)count > 4 || (count && !cars)) return 0;
    const unsigned now = (unsigned)frame;
    if (!camera->valid || camera->planet != planet || camera->track != track ||
        now - camera->frame > 24) {
        /* Unsigned subtraction also resets the trails on a rewind. */
        memset(camera->cars, 0, sizeof camera->cars);
        camera->count = 0;
        camera->frame = now;
        camera->planet = planet;
        camera->track = track;
        camera->valid = 1;
    }
    const unsigned tick = now - camera->frame;
    camera->frame = now;
    const int motion = !(flags & (RNR_LIGHT_LOW | RNR_LIGHT_REDUCE_MOTION));
    const int high = flags & RNR_LIGHT_HIGH;
    const int dim = flags & RNR_LIGHT_REDUCE_FLASH;
    for (int i = 0; i < 3; ++i) out[i] = (unsigned)planet < 6 ? daylight[planet][i] : 1;
    out[3] = (float)flags;
    float *cmd = out + 4;
    for (int i = 0; i < count; ++i) {
        const int32_t *car = cars + i*12;
        const int id = car[0], hp = car[8], jump = car[9];
        if ((unsigned)id >= 4) continue;
        const double x = car[1] + 24., y = car[2] + 26.;
        const double wx = x + left, wy = y + top + jump;
        Vehicle *prev = &camera->cars[id];
        const double mx = wx - prev->x, my = wy - prev->y;
        const int previous = prev->valid && now - prev->frame <= 24 && mx*mx + my*my < 80*80;
        const unsigned dt = previous ? now - prev->frame : 0;
        const double dx = dt ? mx/dt : prev->dx, dy = dt ? my/dt : prev->dy;
        const double speed = sqrt(dx*dx + dy*dy);
        const int braking = previous && prev->speed - speed > 1 && speed > .35;
        const int hit = previous && hp < prev->hp;
        if (tick || !prev->valid) {
            *prev = (Vehicle){wx, wy, dx, dy, speed, now,
                braking ? now + 6 : prev->brake_until,
                hit ? now + 8 : prev->hit_until, hp, 1};
        }
        /* The fragment shader applies the resulting texture to terrain only. */
        draw(&cmd, SHADOW, x+1.5, y+6+jump, 16+jump*.1, 6.5+jump*.04, fmax(.09,.32-jump*.005));
        if (flags & RNR_LIGHT_LOW) continue;
        const int boosted = car[10] && speed > 1.5;
        const double norm = speed > 0 ? speed : 1;
        const double rear_x = x - 12*dx/norm;
        const double rear_y = y - 7*dy/norm + 4;
        if (braking || now < prev->brake_until) draw(&cmd, BRAKE, rear_x, rear_y, 8, 8, .4);
        if (boosted) draw(&cmd, BOOST, rear_x, rear_y, 12, 12, .46);
        if (!dim && now < prev->hit_until) draw(&cmd, HIT, x, y, 24, 24, .35*(prev->hit_until-now)/8);
        if (!motion || !dt) continue;
        if (hit) {
            const int n = high ? 11 : 5;
            for (int j = 0; j < n; ++j) {
                const double angle = 6.283185307179586*j/n + .3*id;
                const double cs = cos(angle), sn = sin(angle);
                emit(camera, dim ? DIM_SPARK : SPARK, x+13*cs+left, y+8*sn+top,
                     1.3*cs, sn-.7, 9u+(unsigned)j%5);
            }
        }
        const double wobble = ((int)(((uint64_t)now*17 + (unsigned)id*31)%19) - 9)/22.;
        if (hp > 0 && hp <= 2 && now%3 < tick)
            emit(camera, SMOKE, x+4+left, y-8+top, wobble, -.84, 21);
        if (!jump && speed > 1 && now%(high ? 2 : 4) < tick)
            emit(camera, boosted ? EXHAUST : DUST + ((unsigned)planet < 6 ? planet : 0),
                 rear_x+left, rear_y+top, wobble-dx*.18, -.2-dy*.12, boosted ? 10 : 7);
    }
    if (motion) trails(camera, &cmd, left, top);
    else camera->count = 0;
    return (int)(cmd - out);
}
