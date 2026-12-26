#include "rnr_sprite12.h"
#include "rnr_paint.h"
#include "rnr_resource.h"
#include "rnr_roster.h"
#include "rnr_shop.h"
#include "rnr_inventory.h"
#include "rnr_dynamite.h"
#include "rnr_grapple.h"
#include "rnr_inferno.h"
#include <string.h>

int rnr_sprite12(JSV10_2Machine *m, unsigned seats) {
    if (!m || !m->rom) return 0;
    const uint8_t *store = m->rom, *r = m->wram;
    uint8_t *tiles = m->ppu.vram;
    uint8_t shadow[512], colors[256];
    /* Four live poses use the first 12 columns of the sheet. The shadow
       occupies columns 12..15 across four rows. Keep the transparent
       bottom half to avoid picking up a previous screen's pixels. */
    /* Map preparation supplies the shared projectiles at 0x6800. */
    if (rnr_resource(store,0x68,shadow,sizeof shadow) != sizeof shadow ||
        rnr_resource(store,0x82,tiles+0x5800,2048) != 2048 ||
        rnr_resource(store,0x3e,colors+128,64) != 64 ||
        rnr_resource(store,0x83,colors+160,32) != 32 ||
        rnr_resource(store,0x81,colors+192,32) != 32) return 0;
    memset(tiles+0x4000,0,0x1800);
    for (unsigned i=0; i<4; ++i) {
        unsigned model = r[0xdf2+i], paint = r[0xe2d+i];
        if (!rnr_model_valid(model) || paint > 9) return 0;
        memcpy(tiles+0x4980+512*i,shadow+128*i,128);
        /* The little map dots use the same paint ramp as the cars. */
        rnr_paint_ramp(colors+32*i,store,paint,i < seats && rnr_paint_available(model,paint));
        memcpy(colors+32*i+12,RNR_TABLE(store,0x590d+32*rnr_chassis(model)+12),20);
    }
    memset(colors+224,0,32);
    for (unsigned i=0; i<128; ++i)
        m->ppu.cgram[128+i] = rnr_resource_word(colors+2*i);
    memset(m->ppu.cgram_known_lo+128,1,128);
    memset(m->ppu.cgram_known_hi+128,1,128);
    memset(m->ppu.vram_known+0x4000,1,0x2000);
    return 1;
}

/* Portrait alignment follows the slot's actual occupant. Bosses use a
   different anchor when played on the left. Custom portraits are full
   width. A displaced opponent can itself be an ordinary hero. */
static unsigned inset(const uint8_t *store, unsigned hero) {
    static const uint8_t as_hero[] = {3,0,3,0,0,1,0,0};
    if (hero >= RNR_ROSTER) return 0;
    if (hero >= RNR_HEROES) hero = as_hero[hero-RNR_HEROES];
    return RNR_BUS_DATA(store,0xac09+hero);
}

void rnr_garage_layout(JSV10_2Machine *m, const RnrMods *mods) {
    uint8_t *r = m->wram, *obj = r+0x13fa;
    const uint8_t *store = m->rom;
    const unsigned planet = r[0x299], slot = r[0x31c] ? 0 : r[0x33c];
    if (planet >= RNR_PLANETS || slot > 1) return;
    const int pair = r[0x31c] && r[0xbff] == 2;
    const unsigned rival = pair ? r[0x29d] : rnr_roster_rival(mods,r,RNR_HEROES+planet);
    memcpy(obj,RNR_TABLE(store,0xa390),21*4);
    obj[8] = 16-inset(store,r[0x29c+slot]);
    obj[4] = 188-(pair || rival < RNR_HEROES || rival >= RNR_ROSTER ?
                  inset(store,rival) : RNR_BUS_DATA(store,0xb62a+planet));
    if (pair) obj[7] |= 64;
    obj[15] |= 64;
    obj[31] |= 64;
    if (slot) obj[82] = 0x5e;

    /* The second profile can temporarily belong to P3/P4. Use the
       active visit's inventory just as the parts screen does. */
    for (unsigned row=0; row<3; ++row) {
        unsigned kind = rnr_gear_label(r,4+row);
        if (kind >= RNR_EQUIPMENT_COUNT) continue;
        obj[18+4*row] = kind == RNR_INFERNO ? RNR_INFERNO_SOCKET :
                     kind == RNR_GRAPPLE ? RNR_GRAPPLE_SOCKET :
                        kind == RNR_DYNAMITE ? RNR_DYNAMITE_SOCKET : kind == RNR_MINIGUN ? 255 : 0x20+2*kind;
        obj[19+4*row] = kind >= 8 ? 0 : RNR_BUS_DATA(store,0xb30b+kind);
        unsigned level = r[0x2b5+rnr_shop_index(r,kind)];
        obj[32+8*row] = 181+4*(level > 7 ? 7 : level);
        obj[36+8*row] = obj[32+8*row]+16;
    }
}
