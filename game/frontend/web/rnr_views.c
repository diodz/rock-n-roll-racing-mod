#include "rnr_views.h"
#include "rnr_chile.h"
#ifdef RNR_INDEPENDENT
#include "rnr_race_host.h"
#include "rnr_race_view.h"
#include "rnr_dynamite.h"
#include "rnr_grapple.h"
#include "rnr_events10.h"
#include "rnr_pickup.h"
#include <math.h>
#endif
#ifdef RNR_LIBRARY
#include "rnr_fleet.h"
#include "rnr_series.h"
#endif
#include <stddef.h>
#include <string.h>

/* These buffers belong to presentation only. In particular, painting a
   different set of seats cannot affect the next simulation or its hash. */
enum { WIDTH = 256, WIDE = 342, HEIGHT = 224, PIXELS = WIDE * HEIGHT };
typedef struct { int valid, x, y, tick; } Lead;
static Lead history[4];
static RnrRaster raster;
static RnrView view;
static int chile;
static int poses[4], seats, lights, frame;
static uint32_t pixels[PIXELS];
/* Contiguous terrain, effects, vehicle ownership. Copy only active pixels. */
static uint16_t maps[PIXELS * 5 / 2];
static float commands[RNR_LIGHT_FLOATS];
static int32_t hatch_draws[1 + 4*7];

/* Four 13-word records plus a count. Each carries the actual paint ramp
   so an opponent and a human can use different shades at the same ID.
   All data is borrowed for one camera or menu, outside rollback state. */
static int32_t models[1+4*13];
static uint32_t backdrop[WIDTH*HEIGHT];
static uint8_t before[WIDTH*HEIGHT], after[WIDTH*HEIGHT];

const int32_t *rnr_model_metadata(void) { return models; }
const uint32_t *rnr_model_backdrop(void) { return backdrop; }

void rnr_model_menu_begin(const uint8_t *screen) {
    memcpy(before,screen,sizeof before);
}

void rnr_model_menu_car(int model,int x,int y,int pose,int flip,int paint,int bank) {
    if (models[0]>=4) return;
    int heading = (24 + (pose*4+1)/3) & 31;
    if (!flip) heading = (16-heading)&31;
    const int32_t row[13] = {model,x,y,pose<0?-1:heading,0,paint,!!flip,pose,bank};
    memcpy(models+1+13*models[0]++,row,sizeof row);
}

void rnr_model_menu_end(const uint8_t *screen) {
    memcpy(after,screen,sizeof after);
}

static uint32_t menu_color(const uint8_t *palette,unsigned i,unsigned light) {
    unsigned value=palette[2*i] | palette[2*i+1]<<8;
    uint32_t rgba=0xff000000u;
    for (int shift=0;shift<24;shift+=8,value>>=5) {
        unsigned c=(value&31)*light/15;
        rgba |= ((c<<3)|(c>>2))<<shift;
    }
    return rgba;
}

void rnr_model_menu_finish(const uint8_t *screen,const uint8_t *palette,unsigned light) {
    for (int i=0;i<models[0];i++) {
        int32_t *row=models+1+13*i;
        int parts=row[3]<0, bank=row[8];
        if (!parts) for (int j=0;j<5;j++)
            row[8+j]=(int32_t)menu_color(palette,bank+1+j,15);
        row[6]=(row[6]&1) | ((int)light<<1);
        for (int j=0;j<(parts?120:48);j++) {
            int y=row[2]+j;
            if ((unsigned)y>=HEIGHT) continue;
            for (int k=0;k<(parts?224:48);k++) {
                int x=row[1]+k;
                if ((unsigned)x>=WIDTH) continue;
                int p=y*WIDTH+x;
                /* An equipment socket, cursor, crane or label wins. */
                backdrop[p]=screen[p]!=after[p]?0:parts?0xff000000u:menu_color(palette,before[p],light);
            }
        }
    }
}

#ifdef __EMSCRIPTEN__
_Static_assert(offsetof(RnrView, hud) == 16 * 4 && offsetof(RnrView, cars) == 29 * 4 &&
               offsetof(RnrView, sprites) == 77 * 4 && sizeof(RnrView) == 221 * 4,
               "Update web/race-views.js for the new scene layout");
#endif

void rnr_hatch_reset(void) {
    hatch_draws[0] = 0;
    models[0] = 0;
}

const int32_t *rnr_hatch_metadata(void) {
    return hatch_draws;
}

/* The HUD and foreground objects can still cover these pixels. The
   remaster uses the final ownership map or menu mask to clip each pose. */
static void record_hatch(int car, int x, int y, int heading, int pitch, int paint, int flip) {
    unsigned count = hatch_draws[0];
    if (count >= 4) return;
    const int32_t row[7] = {car,x,y,heading,pitch,paint,flip};
    memcpy(hatch_draws + 1 + count*7, row, sizeof row);
    hatch_draws[0]++;
}

void rnr_views_reset(void) {
    rnr_hatch_reset();
    memset(history, 0, sizeof history);
    rnr_light_reset();
    raster.ram = NULL;
}

void rnr_views_prepare(const uint8_t *ram, const uint8_t *video, const uint16_t *colors,
                       const int frames[4], int count, int wide, int hd, int light, int now,
                       unsigned planet, unsigned world) {
    seats = count;
    frame = now;
    lights = hd ? light : 0;
    memcpy(poses, frames, sizeof poses);
    rnr_raster_prepare(&raster, ram, video, colors);
    chile = 0;
#ifdef RNR_LIBRARY
    if (world == RNR_WORLD_CHILE) {
        const RnrCourse *course = rnr_series_course(ram[0x13bf]);
        chile = rnr_chile_prepare(&raster, course ? course->name : NULL);
    }
#endif
    if (!chile && world >= 7) rnr_raster_world(&raster, world);
    raster.width = view.width = wide ? WIDE : WIDTH;
    raster.height = view.height = HEIGHT;
    int length = view.width * HEIGHT;
    raster.output = view.pixels = pixels;
    raster.tiles = view.maps = hd ? maps : NULL;
    /* 0 = pixels, 1 = replacement pack, 2 = one packed Family texture.
       A non-null map with no visibility table signals packed output. */
    raster.effects = hd == 1 ? maps + length : NULL;
    raster.owners = hd == 1 ? (uint8_t *)(maps + 2 * length) : NULL;
    view.visible = hd == 1 ? raster.visible : NULL;
    view.light = commands;
    view.planet = (int)planet;
    view.track = ram[0x13bf];
}

static unsigned word(const uint8_t *p) {
    return p[0] | (unsigned)p[1] << 8;
}

/* Keep the signed 16.8 coordinates intact through subtraction. In
   particular, the integer part of -0.5 is -1 on the scrolling map. */
static int fixed(const uint8_t *p) {
    return (int16_t)word(p + 1) * 256 + p[0];
}
static int floor_px(int value) {
    return value / 256 - (value % 256 < 0);
}

static int approach(int current, int target, int step) {
    if (target > current + step) return current + step;
    if (target < current - step) return current - step;
    return target;
}

static uint32_t sheets[4][RNR_SHEET_WORDS];
static uint8_t custom[5];

/* Same packing as web/coachwork.js. One set of poses serves all drivers,
   including opponents with a different paint and split-screen cameras. */
static struct HatchSheet {
    uint32_t colors[10][16];
    uint8_t poses[32][48*48], parts[224*120];
    uint8_t pitched, fleet_paint[4]; /* one-based, zero for other bodies */
    uint8_t slopes[8][17][48*24];   /* two 4-bit palette indices per byte */
} hatch;
_Static_assert(sizeof hatch <= RNR_SHEET_WORDS * 4, "Dealer sheet exceeds staging buffer");

int rnr_view_sheet(unsigned car, const uint32_t *pixels) {
    if (car > RNR_HATCH_SHEET) return 0;
    if (car == RNR_HATCH_SHEET && pixels) {
        const uint8_t *p = (const uint8_t *)pixels;
        for (size_t i = 0; i < sizeof hatch.colors / sizeof *pixels; ++i)
            if (i%16 ? (pixels[i] >> 24) != 255 : pixels[i] != 0) return 0;
        for (size_t i = sizeof hatch.colors; i < offsetof(struct HatchSheet, pitched); ++i)
            if (p[i] >= 16) return 0;
        if (p[offsetof(struct HatchSheet, pitched)] > 1) return 0;
        for (unsigned i = 0; i < 4; ++i)
            if (p[offsetof(struct HatchSheet, fleet_paint)+i] > 10) return 0;
        memcpy(&hatch,pixels,sizeof hatch);
    } else if (pixels) memcpy(sheets[car], pixels, sizeof sheets[car]);
    custom[car] = pixels != NULL;
    return 1;
}

/* Convert one ramp to the shop's 15-bit palette. Painting into the indexed
   layer keeps the claw, cursor, equipment and screen fades in front. */
static int hatch_palette(uint8_t *palette, unsigned bank, unsigned paint) {
    if (!custom[RNR_HATCH_SHEET] || paint >= 10 || bank > 240) return 0;
    for (unsigned i = 0; i < 16; ++i) {
        uint32_t p = hatch.colors[paint][i];
        unsigned c = ((p >> 3)&31) | ((p >> 6)&992) | ((p >> 9)&31744);
        palette[2*(bank+i)] = (uint8_t)c;
        palette[2*(bank+i)+1] = (uint8_t)(c >> 8);
    }
    return 1;
}

int rnr_hatch_sprite(uint8_t *screen, uint8_t *palette, unsigned bank, int x, int y,
                     unsigned paint, unsigned pose, int flip) {
    if (pose > 12 || !hatch_palette(palette,bank,paint)) return 0;
    /* The shop's unflipped half-turn faces left. The generated racing
       sheet runs from nose-on through right-facing to tail-on. */
    unsigned heading = (24 + (pose*4+1)/3) & 31;
    int drawn = 0;
    for (unsigned j = 0; j < 48; ++j) {
        if ((unsigned)y+j >= HEIGHT) continue;
        for (unsigned i = 0; i < 48; ++i) {
            if ((unsigned)x+i >= WIDTH) continue;
            unsigned k = hatch.poses[heading][j*48+(flip ? i : 47-i)];
            if (k) {
                screen[((unsigned)y+j)*WIDTH+(unsigned)x+i] = (uint8_t)(bank+k);
                drawn = 1;
            }
        }
    }
    if (drawn) record_hatch(-1,x,y,heading,0,paint,!flip);
    return 1;
}

int rnr_hatch_parts(uint8_t *screen, uint8_t *palette, unsigned paint) {
    if (!hatch_palette(palette,16,paint)) return 0;
    for (unsigned y = 0; y < 120; ++y)
        for (unsigned x = 0; x < 224; ++x)
            screen[(y+88)*WIDTH+16+x] = (uint8_t)(16+hatch.parts[y*224+x]);
    record_hatch(-1,16,88,-1,0,paint,0);
    return 1;
}

/* Use the same draw order and depth as a priority-3 OBJ. Clear the HD
   replacement identity so a stock chassis cannot cover a new body. */
static void body(int id, unsigned seat, int x, int y, int heading, unsigned paint) {
    const uint32_t *p = seat == RNR_HATCH_SHEET ? NULL : sheets[seat] + heading * 48 * 48;
    const uint8_t *sloped = NULL;
    int mirror = 0, tilt = 0, drawn = 0;
    int rocket = custom[RNR_HATCH_SHEET] && (!p || (hatch.pitched && hatch.fleet_paint[seat]));
    if (rocket && p) paint = hatch.fleet_paint[seat]-1;
#ifdef RNR_INDEPENDENT
    if (rocket && hatch.pitched) {
        const RnrRace *race = rnr_running_race();
        tilt = race ? rnr_race_pitch(&race->cars[id]) : 0;
        if (tilt) {
            mirror = heading > 8 && heading < 24;
            unsigned angle = mirror ? 24-heading : (heading+8)&31;
            sloped = hatch.slopes[tilt+4-(tilt>0)][angle];
        }
    }
#endif
    int end = x + 48 <= view.width ? 48 : view.width - x;
    for (int j = y < 0 ? -y : 0; j < 48 && j + y < HEIGHT; ++j) {
        int start = (y + j) * view.width + x;
        for (int i = x < 0 ? -x : 0; i < end; ++i) {
            const int k = start + i;
            unsigned index = j * 48 + i;
            uint32_t color;
            if (sloped) {
                unsigned n = mirror ? j*48+47-i : index;
                color = hatch.colors[paint][(sloped[n/2] >> (4*(n&1))) & 15];
            } else color = p ? p[index] : hatch.colors[paint][hatch.poses[heading][index]];
            if (!color || raster.depth[k] > 10) continue;
            raster.output[k] = color;
            drawn = 1;
            raster.depth[k] = 10;
            rnr_overlay_cell(&raster,k,id+1,UINT16_MAX);
        }
    }
    /* The heading and pitch identify an already oriented pose. Only
       the packed slope data above needs the internal mirror. */
    if (rocket && drawn) record_hatch(id,x,y,heading,tilt,paint,0);
}

/* Preserve each rectangle before drawing any car, including the car
   behind this one. This makes overlapping new outlines independent. */
static void road_backdrop(int id,int x,int y) {
    const uint8_t *r=raster.ram;
    x+=(int8_t)r[0xb50+id];
    y-=r[0xa45+id];
    int start=x<0?-x:0, end=x+48>view.width?view.width-x:48;
    if (start>=end) return;
    for (int j=y<0?-y:0;j<48 && y+j<HEIGHT;j++)
        memcpy(backdrop+(id*48+j)*48+start,pixels+(y+j)*view.width+x+start,
               (end-start)*sizeof *pixels);
}

/* Reuse the opaque backdrop's alpha for the final layer priority.
   A shadow or a Chile landmark has no terrain ID, just like a missile
   or the HUD. Only the latter should clip a new, wider silhouette. */
static void road_priority(void) {
    for (int i=0;i<models[0];i++) {
        const int32_t *row=models+1+13*i;
        int x=row[1], y=row[2], id=row[7];
        int start=x<0?-x:0, end=x+48>view.width?view.width-x:48;
        for (int j=y<0?-y:0;j<48 && y+j<HEIGHT;j++) {
            int k=(y+j)*view.width+x, dst=(id*48+j)*48;
            for (int u=start;u<end;u++)
                if (raster.depth[k+u]>=10) backdrop[dst+u] &= 0x00ffffffu;
        }
    }
}

static void vehicle(int id, int x, int y) {
    static const int bases[] = {0, 6, 0x60, 0x66};
    const uint8_t *r = raster.ram;
    if (r[0xc86+id] || (!r[0xedf+id] && !r[0xcc1+id])) return;
    x += (int8_t)r[0xb50+id];
    y -= r[0xa45+id];
    if (x >= view.width || y >= HEIGHT || x <= -48 || y <= -48) return;
    int tile = bases[id], flip = r[0xb3b+id] != 0;
    int attr = 0x30 + 2*id + (flip ? 64 : 0);
    const int32_t car[RNR_CAR_WORDS] = {
        id, x, y, r[0xdf2+id], r[0xc7a+id] & 31, flip, poses[id],
        r[0x2a2+id], r[0xedf+id], r[0xa45+id], r[0xe5b+id], (int8_t)r[0x48+id]
    };
    int32_t *shown = view.cars + RNR_CAR_WORDS * view.car_count++;
    memcpy(shown, car, sizeof car);
    unsigned seat = id;
    int rally = 0;
#ifdef RNR_LIBRARY
    seat = rnr_fleet_seat(r,id);
    rally = car[3] == RNR_HATCH && car[7] < 10 && custom[RNR_HATCH_SHEET];
#endif
    int fleet = id < seats && seat < 4 && custom[seat];
    if (raster.tiles && car[8] && poses[id]>=0 && poses[id]<225 &&
        ((fleet && !(hatch.pitched && custom[RNR_HATCH_SHEET] && hatch.fleet_paint[seat])) ||
         (!fleet && !rally && car[3]<5))) {
        int tilt=0;
#ifdef RNR_INDEPENDENT
        const RnrRace *race=rnr_running_race();
        if (race) tilt=rnr_race_pitch(&race->cars[id]);
#endif
        int32_t row[13]={fleet?5+(int)seat:car[3],x,y,car[4],tilt,car[7],flip,id};
        memcpy(row+8,raster.palette+129+16*id,5*sizeof *row);
        memcpy(models+1+13*models[0]++,row,sizeof row);
    }
    if ((fleet || rally) && car[8] && r[0xb37+id] < 45 && (poses[id] < 225 || rally)) {
        shown[6] = -1;
        body(id, fleet ? seat : RNR_HATCH_SHEET, x, y, car[4], car[7]);
        return;
    }
    rnr_sprite(&raster, x+(flip ? 16 : 0), y, 32, tile, attr, id+1, 0);
    rnr_sprite(&raster, x+(flip ? 0 : 32), y, 16, tile+4, attr, id+1, 0);
    rnr_sprite(&raster, x+(flip ? 0 : 32), y+16, 16, tile+36, attr, id+1, 0);
    for (int i = 0; i < 3; ++i)
        rnr_sprite(&raster, x+(flip ? 2-i : i)*16, y+32, 16, tile+64+2*i, attr, id+1, 0);
}

#ifdef RNR_INDEPENDENT
static void effect_pixel(int x, int y, uint32_t color, unsigned depth) {
    if (x < 0 || y < 0 || x >= view.width || y >= HEIGHT) return;
    unsigned k = y*view.width+x;
    if (raster.depth[k] > depth) return;
    raster.output[k] = color;
    raster.depth[k] = (uint8_t)depth;
    rnr_overlay_cell(&raster,k,0,UINT16_MAX);
}

static void hot_pixel(int x, int y, uint32_t color) {
    effect_pixel(x,y,color,10);
}

static const uint32_t ash = 0xff26152e, red = 0xff2335fa, orange = 0xff126cff,
                      amber = 0xff27caff, flare = 0xffc1ffff;

/* Render in the same isometric coordinates as the collision pass. Each
   tongue has a white core, an orange body and a separated rising ember.
   Only the race clock drives the animation, including in split screen. */
static void tongue(int x, int y, unsigned seed, int size, unsigned depth) {
    int h=size+(int)(seed%4);
    int curl=(int)(seed%5)-2;
    for (int j=0; j<h; ++j) {
        int w=1+(h-j)*2/5;
        int u=x+curl*j/h;
        for (int i=-w; i<=w; ++i) {
            int edge=(i<0 ? -i : i)*2+j;
            effect_pixel(u+i,y-j,edge>=h ? red : edge*3>=h*2 ? orange :
                         edge*3>=h ? amber : flare,depth);
        }
    }
    if (seed%3==0) effect_pixel(x+curl,y-h-2,amber,depth);
}

/* Anchor the base at the center of the actual two-tile oil decal.
   The pickup offset belongs only to the car contact calculation. */
static void pool(int col, int row, unsigned frame) {
    int x=8*col+8-view.left, y=8*row+4-view.top;
    if (x < -16 || x > view.width+16 || y < -8 || y > HEIGHT+16) return;
    for (int j=-3; j<=3; ++j) {
        int w=11-j*j;
        for (int i=-w; i<=w; ++i)
            effect_pixel(x+i,y+j,i==-w || i==w ? red : ash,8);
    }
    for (int i=0; i<6; ++i)
        tongue(x-8+i*3,y+((i+1)%3)-1,frame+col+7*i,5+i%3,8);
}

static void fire_scene(const RnrRace *race, const RnrGrid *grid) {
    unsigned frame=race->tick/3;
    for (unsigned i=0; i<grid->item_count; ++i) {
        const RnrRaceItem *p=&grid->items[i];
        if (race->taken[i]>=2 && p->tile==RNR_TILE_OIL)
            pool(p->col,p->row,frame);
    }
    for (unsigned i=0; i<sizeof race->drops/sizeof race->drops[0]; ++i) {
        const RnrRaceDrop *p=&race->drops[i];
        if (p->oil_hits>=16 && p->tile==RNR_TILE_OIL)
            pool(p->col,p->row,frame);
    }
    for (unsigned i=0; i<4; ++i) {
        const RnrRaceCar *c=&race->cars[i];
        if (!c->flaming) continue;
        int x=floor_px(2*c->vehicle.x)+480-view.left;
        int y=floor_px(c->vehicle.y)+344-view.top-(c->height>>8);
        if (x < -128 || x > view.width+128 || y < -64 || y > HEIGHT+76) continue;
        int h=c->vehicle.heading>>1;
        int ux=rnr_vehicle_sine(h+4), uy=-rnr_vehicle_sine(h);
        /* Paint the cooling edges first, then the hotter moving core. */
        for (int j=16; j>=0; --j) {
            int side=(j+1)/2, ray=(j&1) ? -side : side;
            int reach=RNR_FIRE_REACH-side*side/12;
            for (int d=8; d<=reach; d+=3) {
                int lateral=ray*d/20;
                int dx=(ux*d-uy*lateral)/256, dy=(uy*d+ux*lateral)/256;
                if (!rnr_flame_clear(grid,c,dx,dy)) break;
                unsigned seed=frame+7*(ray+8)+d/3;
                int u=x+2*dx, v=y+dy+2;
                if (side<4 || seed%5)
                    tongue(u,v,seed,side>5 ? 3 : 6,9);
                if (side<=3 && d<44+(int)(frame%5))
                    for (int a=-2; a<=2; ++a)
                        for (int b=-3; b<=0; ++b)
                            effect_pixel(u+a,v+b,side<=1 ? flare : amber,9);
            }
        }
    }
}

/* The pull points at the rubbing wheel. Throw hot fragments back along
   the slide, with a small fan so even a stalled car still sheds sparks. */
static void scrape(int x, int y, double fx, double fy, const RnrVehicle *car, unsigned tick) {
    x += (int)(22*fx);
    y += 4 + (int)(16*fy);
    if (x < -30 || y < -30 || x >= view.width+30 || y >= HEIGHT+30) return;
    int vx = 2*car->vx, vy = car->vy;
    double speed = sqrt(vx*vx + vy*vy + 100);
    for (int i = 0; i < 7; ++i) {
        int age = (tick/2 + i*3) & 7;
        double dx = fx - 2*vx/speed + (i-3)*fy/2;
        double dy = fy - 2*vy/speed - (i-3)*fx/2;
        for (int j = 0; j <= 2; ++j) {
            double t = age + j*0.5;
            int a = x + (int)(t*dx);
            int b = y + (int)(t*dy - t*(8-t)*(1+i%3)/5);
            effect_pixel(a,b,j == 0 ? orange : age < 4 ? flare : amber,9);
        }
    }
    effect_pixel(x,y,flare,9);
}

/* Draw under the cars, before saving the road for replacement bodies. A
   cable can cross another camera even when both ends are out of view. */
static void grapple(int x, int y, int tx, int ty, const RnrRaceObject *o, const RnrRace *race) {
    int taut = o->target < 4, margin = taut && o->scraping ? 52 : 10;
    if ((x < -margin && tx < -margin) || (x >= view.width+margin && tx >= view.width+margin) ||
        (y < -margin && ty < -margin) || (y >= HEIGHT+margin && ty >= HEIGHT+margin)) return;
    int dx = tx-x, dy = ty-y;
    int ax = dx < 0 ? -dx : dx, ay = dy < 0 ? -dy : dy;
    int steps = ax > ay ? ax : ay;
    if (!steps) return;
    const uint32_t *metal = rnr_grapple_colors;
    unsigned tick = race->tick;
    /* The moving bands heat up first. Near the breaking point the
       whole cable goes red with a traveling white-hot highlight. */
    int strain = taut && o->phase ? 1+3*o->phase/RNR_HOOK_BREAK : 0;
    uint32_t braid = strain >= 3 ? red : strain == 2 ? amber : metal[5];
    uint32_t twist = strain ? orange : metal[3];
    uint32_t rim = strain ? red : metal[8];
    uint32_t core = strain ? flare : metal[9];
    /* Steel braid with moving ferrules. They travel back to the winch
       when the hook bites. Keep the pattern anchored outside the crop. */
    int u = ay > ax, v = !u, error = ax-ay;
    int a = x, b = y;
    for (int i = 0; i <= steps; ++i) {
        int band = (i + (taut ? tick : 0)) & 15;
        int collar = taut && band < 3+strain;
        effect_pixel(a-u,b-v,collar ? rim : metal[1],9);
        effect_pixel(a+u,b+v,metal[collar ? 7 : 1],9);
        effect_pixel(a,b,collar ? core : (band&3) == 3 ? twist : braid,9);
        int twice = 2*error;
        if (twice > -ay) { error -= ay; a += dx < 0 ? -1 : 1; }
        if (twice < ax)  { error += ax; b += dy < 0 ? -1 : 1; }
    }
    /* Rotate the shop harpoon into the actual projected line. On contact
       its point sits inside the bumper while the flukes remain visible. */
    double length = sqrt((double)dx*dx + (double)dy*dy);
    double fx = dx/length, fy = dy/length;
    if (taut) {
        if (o->scraping & (1u << o->owner)) scrape(x,y,fx,fy,&race->cars[o->owner].vehicle,tick);
        if (o->scraping & (1u << o->target)) scrape(tx,ty,-fx,-fy,&race->cars[o->target].vehicle,tick+7);
        double inset = 12 + 6*fx*fx;
        if (inset > length/2) inset = length/2;
        tx -= (int)(fx*inset);
        ty -= (int)(fy*inset);
    }
    for (int j = -10; j <= 10; ++j) {
        for (int i = -10; i <= 10; ++i) {
            int col = (int)(8 - fy*i + fx*j), row = (int)(7 - fx*i - fy*j);
            if ((unsigned)col >= 16 || (unsigned)row >= 13) continue;
            uint32_t color = rnr_grapple_color(rnr_grapple_rows[row][col],15);
            if (color) effect_pixel(tx+i,ty+j,color,9);
        }
    }
}

/* The camera doubles world X. Trace the actual damage boundary on the
   ground, under vehicles. One dash burns red each tick, clockwise from noon. */
static int ring_sine(int i) {
    static const int8_t sine[] = {0,16,31,45,59,71,81,89,95,99,100,99,95,89,81,71,59,45,31,16};
    return i%40 < 20 ? sine[i%20] : -sine[i%20];
}

static void danger_ring(int x, int y, int age, int blast) {
    int radius = blast && age < 3 ? RNR_BLAST_RADIUS*(age+1)/4 : RNR_BLAST_RADIUS;
    int pulse = age % (age < RNR_FUSE_TICKS*3/4 ? 8 : 5) < 3;
    int head = age*40/RNR_FUSE_TICKS;
    int line = blast ? age < 4 : pulse;
    int length = blast ? 16 - (age > 3 ? (age-3)*5 : 0) : 11;
    for (int i = 0; i < 40; ++i) {
        int u = ring_sine(i), v = ring_sine(i+30);
        int du = ring_sine(i+1)-u, dv = ring_sine(i+31)-v;
        uint32_t color = i == head ? flare : i < head ? (pulse ? orange : red) : (pulse ? amber : orange);
        if (blast) color = age < 2 ? flare : age < 4 ? amber : red;
        for (int j = 0; j < length; ++j) {
            int a = x + 2*radius*(16*u+du*j)/1600;
            int b = y + radius*(16*v+dv*j)/1600;
            effect_pixel(a,b+1+line,blast ? red : ash,8);
            if (line) effect_pixel(a,b+1,blast ? orange : color,9);
            effect_pixel(a,b,color,9);
            effect_pixel(a+1,b,color,9);
        }
    }
}

static void burning_fuse(int x, int y, int age) {
    danger_ring(x,y,age,0);
    /* A low pool of light, then sparks rising from the tip of the fuse. */
    for (int i = -11; i <= 11; ++i) {
        int height = 3-i*i/40;
        for (int j = -height; j <= height; ++j)
            effect_pixel(x+i,y+5+j,j == height ? ash : age%6 < 3 ? orange : red,9);
    }
    for (int j = 0; j < 16; ++j)
        for (int i = 0; i < 16; ++i) {
            uint32_t color = rnr_dynamite_color(rnr_dynamite_rows[j][i],15);
            if (color) hot_pixel(x+i-8,y+j-9,color);
        }
    for (int i = 0; i < 4; ++i) {
        int t = (age+2*i)%8;
        int a = x+4+(2*i-3)*(t+2)/3, b = y-8-t;
        hot_pixel(a,b,t < 3 ? flare : amber);
        hot_pixel(a,b+1,orange);
    }
}

static void explosion(int x, int y, int t) {
    danger_ring(x,y,t,1);
    /* Deterministic fragments follow short arcs. No simulation RNG or
       additional object slots are consumed by the blast. */
    for (int i = 0; i < 20; ++i) {
        int angle = 2*i + (i%3 == 0);
        int distance = 30+(t+1)*(4+i%5);
        int height = (t+1)*(5-t)*(i%4)/2;
        for (int j = 0; j <= 13-2*t; ++j) {
            int u = x + ring_sine(angle)*(distance-j)/100;
            int v = y + ring_sine(angle+30)*(distance-j)/200 - height;
            hot_pixel(u,v+1,red);
            hot_pixel(u,v,j >= 5 ? orange : amber);
            if (!j) hot_pixel(u+1,v,i%3 ? flare : ash);
        }
    }
    /* Scalloped fire front. The lobes rise, cool and separate, leaving
       gaps to see the cars through as the shockwave reaches the perimeter. */
    for (int i = 0; i < 9; ++i) {
        int side = i < 8, dist = side ? 9+(2+i%2)*t : 0;
        int angle = i*5 + (i%3 == 1);
        int u = x + ring_sine(angle)*dist/75, v = y-2*t + ring_sine(angle+30)*dist/110;
        int radius = (side ? 10+(i*7)%5 : 14) - (t > 1 ? 2*(t-1) : 0);
        if (side) v -= t*((i+1)%3);
        int rr = radius*radius;
        for (int j = -radius; j <= radius; ++j)
            for (int k = -radius; k <= radius; ++k) {
                int d = j*j+k*k;
                if (d > rr) continue;
                int heat = d*6/rr + t - (side ? 0 : 2);
                uint32_t c = heat < 2 ? flare : heat < 4 ? amber : heat < 5 ? orange :
                             heat < 6 ? red : heat < 8 ? 0xff32237e : ash;
                hot_pixel(u+k,v+j,c);
            }
    }
}

static int dynamite_effect(unsigned id, int x, int y) {
    const RnrRace *race = rnr_running_race();
    if (!race || id >= RNR_OBJECT_SLOTS) return 0;
    const RnrRaceObject *o = &race->objects[id];
    if (o->kind == RNR_DYNAMITE_STICK && o->phase < RNR_FUSE_TICKS) burning_fuse(x,y,o->phase);
    else if (o->kind == RNR_DYNAMITE_BLAST && o->phase < RNR_BLAST_TICKS) explosion(x,y,o->phase);
    else return 0;
    return 1;
}

static int vulcan_effect(unsigned id, int x, int y) {
    const RnrRace *race = rnr_running_race();
    if (!race || id >= RNR_OBJECT_SLOTS) return 0;
    const RnrRaceObject *o = &race->objects[id];
    if (o->kind != RNR_TRACER && o->kind != RNR_SPARK) return 0;
    const uint32_t white = 0xffe9ffff, gold = 0xff29d5ff, ember = 0xff1956fe;
    if (o->kind == RNR_TRACER) {
        int dx = 2*o->vx, dy = o->vy;
        int ax = dx < 0 ? -dx : dx, ay = dy < 0 ? -dy : dy;
        int length = ax > ay ? ax : ay;
        for (int i=7; length && i>=0; --i) {
            int u = x-i*dx/length, v = y-i*dy/length;
            hot_pixel(u+(ax<ay),v+(ax>=ay),i<4 ? gold : ember);
            hot_pixel(u,v,i<3 ? white : i<6 ? gold : ember);
        }
        if (o->life != RNR_TRACER_LIFE) return 1;
    }
    static const int ray[6][2] = {{2,0},{1,-1},{-1,-2},{-2,0},{-1,1},{1,2}};
    int radius = o->kind == RNR_SPARK ? 2+o->phase : 1;
    for (int i=0; i<6; ++i) {
        hot_pixel(x+radius*ray[i][0],y+radius*ray[i][1],i&1 ? white : ember);
        hot_pixel(x+(radius-1)*ray[i][0],y+(radius-1)*ray[i][1],gold);
    }
    hot_pixel(x,y,white);
    return 1;
}
#endif

const RnrView *rnr_view_draw(int car, int look, int max_hp, int pickup) {
    const uint8_t *r = raster.ram;
    if (!r || (unsigned)car >= (unsigned)seats || (unsigned)car >= 4) return NULL;
    int cx = fixed(r + 0xdc + 3*car), cy = fixed(r + 0xee + 3*car);
    /* Advance the lead once per vehicle update, even when display frames
       are skipped. Keep it in 256-wide coordinates across aspect changes. */
    Lead *prev = &history[car];
    int tick = r[0xc56], step = 2 * ((tick - prev->tick) & 255);
    int tx = look & 255, ty = 100 + 2 * ((look >> 8) - 44);
    int ox = prev->valid ? approach(prev->x, tx, step) : tx;
    int y = prev->valid ? approach(prev->y, ty, step) : ty;
    *prev = (Lead){1, ox, y, tick};
    int x = ox + (view.width - WIDTH) / 2;
    view.car = car;
    view.x = x;
    view.y = y;
    view.left = floor_px(2*cx) + 456 - x;
    view.top = floor_px(cy) + 325 - y;
    view.car_count = view.sprite_count = 0;
    rnr_terrain(&raster, view.left, view.top);
    if (chile) rnr_chile_draw(&raster, chile, view.left, view.top);

#ifdef RNR_INDEPENDENT
    const RnrRace *race = rnr_running_race();
    if (race) fire_scene(race,rnr_running_grid());
    if (race) for (unsigned i = 0; i < RNR_OBJECT_SLOTS; ++i) {
        const RnrRaceObject *o = &race->objects[i];
        if (o->kind != RNR_HOOK || o->owner >= 4) continue;
        const RnrRaceCar *c = &race->cars[o->owner];
        grapple(x + 2*floor_px(c->vehicle.x-cx) + 24, y + floor_px(c->vehicle.y-cy) + 19 - (c->height >> 8),
                x + 2*floor_px(o->x-cx) + 8, y + floor_px(o->y-cy) + 8 - o->z,
                o, race);
    }
#endif
    if (raster.tiles) {
        memset(backdrop,0,4*48*48*sizeof *backdrop);
        for (int i=0;i<4;i++) if (!r[0xc86+i] && r[0xedf+i])
            road_backdrop(i,x+2*floor_px(fixed(r + 0xdc + 3*i)-cx),y+floor_px(fixed(r + 0xee + 3*i)-cy));
    }
    /* Respect the original OAM order, including overlaps and bridges. */
    for (int slot = 18; slot >= 0; slot -= 6) {
        for (int i = 0; i < 4; ++i) {
            if (r[0xb3f+i] != slot) continue;
            vehicle(i, x + 2*floor_px(fixed(r + 0xdc + 3*i) - cx),
                    y + floor_px(fixed(r + 0xee + 3*i) - cy));
        }
    }
#ifdef RNR_INDEPENDENT
    if (race) for (unsigned i=0; i<4; ++i) {
        const RnrRaceCar *c=&race->cars[i];
        if (!c->burn) continue;
        int u=x+2*floor_px(c->vehicle.x-cx)+24;
        int v=y+floor_px(c->vehicle.y-cy)+18-(c->height>>8);
        for (int j=-1; j<=1; ++j)
            tongue(u+5*j-c->vehicle.vx/4,v-c->vehicle.vy/8,race->tick/3+5*(j+1),4+c->burn/10,10);
    }
#endif
    for (int k = 46; k >= 0; k -= 2) {
        if (!r[0xf11+k]) continue;
        unsigned handler = word(r + 0xf41+k);
        if (handler == 0x8aba || handler == 0x8b18 || handler == 0x8b27) continue;
        int sx = x + 2*floor_px(fixed(r+0xf72+2*k)-cx);
        int sy = y + floor_px(fixed(r+0xfd2+2*k)-cy) - (int16_t)word(r+0x1031+k);
        int size = r[0x1211+k] & 1 ? 32 : 16;
        int tile = r[0x11b1+k], attr = r[0x11e1+k];
        int margin = 0;
#ifdef RNR_INDEPENDENT
        /* A visible portion of the warning can outlive its 16px sprite. */
        if (tile == RNR_DYNAMITE_TILE || tile == RNR_BLAST_TILE) margin = RNR_BLAST_RADIUS;
#endif
        if (sx >= view.width+2*margin || sy >= HEIGHT+margin ||
            sx+size <= -2*margin || sy+size <= -margin) continue;
        const int32_t sprite[RNR_SPRITE_WORDS] = {k/2, sx, sy, size, tile, attr};
        memcpy(view.sprites + RNR_SPRITE_WORDS * view.sprite_count++, sprite, sizeof sprite);
#ifdef RNR_INDEPENDENT
        if (tile == RNR_HOOK_TILE && race && race->objects[k/2].kind == RNR_HOOK) continue;
        if (margin && dynamite_effect(k/2,sx+8,sy+8)) continue;
        if ((tile == RNR_TRACER_TILE || tile == RNR_SPARK_TILE) && vulcan_effect(k/2,sx+8,sy+8)) continue;
#endif
        rnr_sprite(&raster, sx, sy, size, tile, attr, 0, 1);
    }
    rnr_hud(&raster, car, seats, x, y, max_hp, pickup, view.hud);
    if (raster.tiles) road_priority();
    view.light_count = rnr_light_prepare(commands, car, frame, lights, view.planet, view.track,
                                         view.left, view.top, view.car_count, view.cars);
    return &view;
}
