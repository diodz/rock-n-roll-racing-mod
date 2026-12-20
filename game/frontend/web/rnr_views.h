#ifndef RNR_VIEWS_H
#define RNR_VIEWS_H

#include <stdint.h>
#include "rnr_hud.h"
#include "rnr_light.h"

/* Worker-local, borrowed until the next draw. The Wasm adapter reads the
   words in web/race-views.js. Only the selected camera leaves the worker. */
enum { RNR_CAR_WORDS = 12, RNR_SPRITE_WORDS = 6 };
typedef struct {
    int32_t car, left, top, width, height, x, y, planet, track;
    int32_t car_count, sprite_count, light_count;
    uint32_t *pixels;
    uint16_t *maps;
    uint8_t *visible;
    float *light;
    int32_t hud[RNR_HUD_WORDS];
    int32_t cars[4 * RNR_CAR_WORDS];
    int32_t sprites[24 * RNR_SPRITE_WORDS];
} RnrView;

/* Fleet seats 0–3 use RGBA. Slot 4 holds the dealer hatchback's indexed
   poses, paint ramps and large parts portrait, all presentation-only. */
enum { RNR_SHEET_WORDS = 32 * 48 * 48, RNR_HATCH_SHEET = 4 };
int rnr_view_sheet(unsigned car, const uint32_t *pixels);
int rnr_hatch_sprite(uint8_t *screen, uint8_t *palette, unsigned bank, int x, int y,
                     unsigned paint, unsigned pose, int flip);
int rnr_hatch_parts(uint8_t *screen, uint8_t *palette, unsigned paint);
/* Borrowed for one draw. The count precedes up to four rows of
   car (-1 for menus), x, y, heading (-1 for parts), pitch, paint, flip. */
void rnr_hatch_reset(void);
const int32_t *rnr_hatch_metadata(void);
/* Remastered bodywork can expose road and turntable pixels normally
   hidden by the 48px OBJ. Retain them separately from the original view. */
void rnr_model_menu_begin(const uint8_t *screen);
void rnr_model_menu_car(int model,int x,int y,int pose,int flip,int paint,int bank);
void rnr_model_menu_end(const uint8_t *screen);
void rnr_model_menu_finish(const uint8_t *screen,const uint8_t *palette,unsigned light);
const int32_t *rnr_model_metadata(void);
const uint32_t *rnr_model_backdrop(void);
void rnr_views_reset(void);
void rnr_views_prepare(const uint8_t *ram, const uint8_t *video, const uint16_t *colors,
                       const int poses[4], int seats, int wide, int hd, int light, int frame,
                       unsigned planet, unsigned world);
const RnrView *rnr_view_draw(int car, int look, int max_hp, int pickup);
#endif
