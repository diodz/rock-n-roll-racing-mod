#include "rnr_options.h"
#include "rnr_callouts.h"
#include "rnr_driver_menu.h"
#include "rnr_flow.h"
#include "rnr_password.h"
#include "rnr_resource.h"
#include "rnr_shop.h"
#include <emscripten/emscripten.h>
#include <string.h>

enum { MUSIC=0x334, SFX=0x333, LARRY=0x335, CURSOR=0x13b8, LIGHT=0x35f };
enum { UP=0x800, DOWN=0x400, CONFIRM=0xd3c0, NEXT=0x10, PREV=0x20, SELECT=0x2000 };
enum { QUIET=1, MOVE, ACCEPT, STOP_MUSIC, START_MUSIC };

/* This range is private to the native flow. Keeping the preview decoder
   here means the shop and Versus share it without changing old saves. */
enum { OWNER=0x1fc00, LEAVING, BLINK, WORD, HELD, VOICE=HELD+2 };
_Static_assert(VOICE+sizeof(RnrCallouts) <= 0x1fd00,"Options scratch space exceeded");

static void hold(uint8_t *r, uint16_t pad) {
    r[HELD] = (uint8_t)pad;
    r[HELD+1] = pad>>8;
}

static int showing(const uint8_t *r) {
    return r && r[0x355] == SHOP_OPTIONS && rnr_flow_active(r);
}

extern const uint8_t *rnr_career_ram(void);
EMSCRIPTEN_KEEPALIVE int rnr_options_active(void) {
    const uint8_t *r = rnr_career_ram();
    return showing(r) && r[LIGHT] == 15 && !r[LEAVING];
}

void rnr_options_latch(uint8_t *r, const uint16_t held[4]) {
    if (showing(r) && r[OWNER] < 4)
        hold(r,rnr_resource_word(r+HELD) & held[r[OWNER]]);
}

int rnr_options_valid(const uint8_t *r, unsigned player) {
    if (!showing(r) || player >= 4 || player != r[OWNER] || r[CURSOR] > 3 ||
        r[LIGHT] > 15 || r[LEAVING] > 1 || r[BLINK] >= 30 || r[WORD] >= 40 ||
        (r[LEAVING] && (r[CURSOR] != 3 || r[LIGHT] == 15)) ||
        r[MUSIC] > 1 || r[SFX] > 1 || r[LARRY] > 1 || r[0x336] > 2) return 0;
    RnrCallouts voice;
    memcpy(&voice,r+VOICE,sizeof voice);
    return voice.enabled <= 1 && voice.phase < 4096 && voice.duck <= 1024 &&
           (voice.word < 40 || voice.word == 255) && voice.follow == 255;
}

void rnr_options_start(JSV10_2Machine *m, const RnrMods *mods, unsigned player, uint16_t held) {
    uint8_t *r = m->wram;
    r[0x355] = SHOP_OPTIONS;
    r[LIGHT] = 0;
    r[CURSOR] = 3;
    r[OWNER] = player;
    r[LEAVING] = r[BLINK] = r[WORD] = 0;
    hold(r,held);
    rnr_callouts_bind(m,mods);
    RnrCallouts voice = {.word=255,.follow=255};
    memcpy(r+VOICE,&voice,sizeof voice);
}

static void preview(uint8_t *r, unsigned word) {
    RnrCallouts voice = {.enabled=1,.word=word,.follow=255};
    memcpy(r+VOICE,&voice,sizeof voice);
}

void rnr_options_mix(uint8_t *r, int16_t *left, int16_t *right) {
    if (!showing(r)) return;
    RnrCallouts voice;
    memcpy(&voice,r+VOICE,sizeof voice);
    if (!voice.enabled) return;
    rnr_callouts_mix(&voice,left,right);
    if (voice.word == 255 && !voice.duck) voice.enabled = 0;
    memcpy(r+VOICE,&voice,sizeof voice);
}

int rnr_options_input(JSV10_2Machine *m, const RnrMods *mods, uint16_t pad) {
    uint8_t *r = m->wram;
    (void)mods;
    unsigned edge = pad & ~rnr_resource_word(r+HELD);
    hold(r,pad);
    r[BLINK] = (r[BLINK]+1)%30;
    if (r[LEAVING]) {
        if (r[LIGHT]) { --r[LIGHT]; return QUIET; }
        memset(r+OWNER,0,VOICE+sizeof(RnrCallouts)-OWNER);
        r[0x355] = 0;
        return -1;
    }
    if (r[LIGHT] < 15) { ++r[LIGHT]; return QUIET; }
    if (edge & (UP|DOWN)) {
        r[CURSOR] = (r[CURSOR] + (edge & UP ? 3 : 1)) % 4;
        r[BLINK] = 0;
        return MOVE;
    }
    if (r[CURSOR] == 2 && (edge & (NEXT|PREV|SELECT))) {
        if (edge & (NEXT|PREV)) r[WORD] = (r[WORD] + (edge & PREV ? 39 : 1)) % 40;
        if (!r[LARRY]) preview(r,r[WORD]);
        return QUIET;
    }
    if (!(edge & CONFIRM)) return QUIET;
    switch (r[CURSOR]) {
    case 0:
        r[MUSIC] ^= 1;
        return r[MUSIC] ? STOP_MUSIC : START_MUSIC;
    case 1:
        r[SFX] ^= 1;
        return ACCEPT;
    case 2:
        r[LARRY] ^= 1;
        /* A final "Ouch!" acknowledges muting, "Whoa!" restores Larry. */
        preview(r,r[LARRY] ? 1 : 8);
        return ACCEPT;
    default:
        r[LEAVING] = 1;
        --r[LIGHT];
        return ACCEPT;
    }
}

int rnr_options_advance(JSV10_2Machine *m, int action) {
    /* Music stop and restart use the music port even when SFX are off. */
    if (action == STOP_MUSIC || action == START_MUSIC)
        return rnr_menu_command(m,action == STOP_MUSIC ? 1 : 2,1);
    return rnr_menu_tick(m,action-QUIET);
}

/* The display cars are fixed showroom poses. Their paint uses the first
   six colors and their chassis supplies the other ten. */
static struct {
    uint8_t scene[256*224], palette[512], arrow[128];
    int ready;
} art;

static int prepare(const uint8_t *store) {
    if (art.ready) return 1;
    if (!rnr_shop_scene(store,0x63,0x19,art.scene,art.palette) ||
        rnr_resource(store,0x65,art.arrow,sizeof art.arrow) != sizeof art.arrow ||
        rnr_resource(store,0x67,art.palette+384,64) != 64) return 0;
    static const uint8_t models[] = {0,1,3,4}, trims[] = {0,1,4,5};
    static const uint8_t paints[] = {0,4,5,3};
    static const uint8_t x[] = {12,13,198,197}, y[] = {17,82,18,78};
    for (unsigned i=0; i<4; ++i) {
        uint8_t *ramp = art.palette+256+32*i;
        memcpy(ramp,RNR_TABLE(store,0x590d+32*paints[i]),12);
        memcpy(ramp+12,RNR_TABLE(store,0x590d+32*trims[i]+12),20);
        unsigned offset = 0x50000+(45*models[i]+3)*0x480;
        rnr_shop_tile(art.scene,RNR_TABLE(store,offset),6,0,x[i],y[i],48,128+16*i,i<2);
    }
    rnr_shop_label(art.scene,96,24,0,rnr_shop_text(store,0x6c));
    art.ready = 1;
    return 1;
}

int rnr_options_art(uint32_t *rgba, const uint8_t *store, const uint8_t *r) {
    if (!rgba || !r || !store || !prepare(store) || r[CURSOR] > 3 || r[LIGHT] > 15) return 0;
    uint8_t screen[256*224];
    memcpy(screen,art.scene,sizeof screen);
    static const unsigned switches[] = {MUSIC,SFX,LARRY};
    for (unsigned i=0; i<3; ++i)
        rnr_shop_label(screen,144,48+16*i,0,rnr_shop_text(store,r[switches[i]] ? 0x6d : 0x6e));
    if (r[BLINK] < 20)
        rnr_shop_tile(screen,art.arrow,2,0,78,48+16*r[CURSOR],16,192,0);
    if (!r[0x31c]) {
        rnr_shop_label(screen,64,152,0,rnr_shop_text(store,0x6f+r[0x336]));
        rnr_shop_label(screen,r[0x336]?128:120,152,0,rnr_shop_text(store,0x72));
        for (unsigned slot=0; slot<2 && slot<r[0xbff]; ++slot) {
            unsigned seat = slot ? (r[OWNER] ? r[OWNER] : 1) : r[0xbff] == 1 && r[0x33b];
            char name[] = "PLAYER 1", code[15];
            name[7] += (char)seat;
            rnr_shop_label(screen,32,168+16*slot,0,name);
            rnr_shop_label(screen,104,168+16*slot,0,
                           rnr_password_encode(code,r,slot) ? code : "USE SAVE FILE");
        }
    }
    rnr_shop_rgba(rgba,screen,art.palette,r[LIGHT]);
    return 1;
}
