#include "rnr_versus.h"
#include "rnr_driver_art.h"
#include "rnr_garage_art.h"
#include "rnr_options.h"
#include "rnr_results_art.h"
#include "rnr_resource.h"
#include <string.h>

RnrShopView rnr_versus_dealer(const uint8_t *r, const RnrVersus *v) {
    RnrShopView view = {.player=v->player,.slot=r[0x2c8],.cursor=r[0x13b8],.planet=r[0x299],
                        .claw_x=r[RNR_CLAW_X],.rotation=r[RNR_CAR_ROTATION],
                        .brightness=r[0x35f],.frame=v->ticks,.versus=1,
                        .text_id=v->message,.animation=v->animation,.banner=v->mandatory && r[0xbff]==2};
    memcpy(view.models,r+0xdf2,3);
    memcpy(view.paints,r+0xe2d,3);
    return view;
}

int rnr_versus_art(uint32_t *rgba, const uint8_t *store, const RnrAssets *assets, const uint8_t *r) {
    RnrVersus v;
    memcpy(&v,r+RNR_VS_OFFSET,sizeof v);
    unsigned cursor = r[0x13b8], light = r[0x35f];
    switch (r[0x355]) {
    case 24: {
        int left = 25-(int16_t)rnr_resource_word(r+0x2c4);
        if (r[0x2d4]) return rnr_planet_art(rgba,store,assets,cursor,light,left,v.ticks);
        return rnr_driver_art(rgba,store,assets,cursor,v.player,light,left,v.ticks);
    }
    case SHOP_GARAGE:
        return rnr_garage_art(rgba,store,assets,r,0,v.opponent,cursor,v.ticks);
    case SHOP_DEALER: {
        RnrShopView view = rnr_versus_dealer(r,&v);
        return rnr_shop_art(rgba,store,&view);
    }
    case SHOP_PARTS: {
        RnrShop view = {.cursor=cursor,.ticks=v.ticks,.player=v.player};
        return rnr_parts_view(rgba,store,r,&view);
    }
    case SHOP_OPTIONS: return rnr_options_art(rgba,store,r);
    case 18: return rnr_results_art(rgba,store,assets,r,v.drivers,v.ticks,r[0xbff],0);
    default: return 0;
    }
}
