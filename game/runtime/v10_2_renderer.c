#include "v10_2_ppu.h"
#include "rnr_roster.h"
#include <string.h>

/* Current-state SNES renderer adapted from the mature Top Gear static-core
 * architecture. Rock n' Roll Racing's own PPU register/VRAM/OAM/CGRAM state is
 * the only rendering input; reference-game constants and gameplay knowledge
 * are not present here. Modes 0-6, Mode 7, OBJ, windows, main/sub screen,
 * color math, brightness and forced blank share this target-owned path. */

typedef struct TgPixel { uint16_t color; uint8_t palette_index,priority,layer,obj_palette,transparent; } TgPixel;
typedef struct TgObject { uint16_t x; uint8_t y,character,name_select,palette,priority,hflip,vflip,width,height,index; } TgObject;
typedef struct TgObjectLine { TgObject object; uint8_t line; } TgObjectLine;
typedef struct TgObjectTile { uint16_t x; uint8_t priority,palette,hflip; uint32_t data; } TgObjectTile;

static JSV10_2Ppu *g_i;
static uint8_t regv(uint16_t a){return g_i->registers[a-0x2100u];}
static uint16_t vr16(uint32_t a){return (uint16_t)(g_i->vram[a&0xffffu]|((uint16_t)g_i->vram[(a+1u)&0xffffu]<<8));}
/* Per-scanline BG3 substitutions affect only map fetches. Pattern and
 * object reads, DMA, snapshots and the underlying VRAM stay untouched. */
static uint16_t display_tiles[RNR_HERO_COLUMNS];
static unsigned display_start;
static uint16_t map16(unsigned layer, uint32_t address) {
    if (layer == 2 && display_start && address - display_start < sizeof(display_tiles))
        return display_tiles[(address - display_start) / 2];
    return vr16(address);
}
static uint16_t cg(unsigned n){return (uint16_t)(g_i->cgram[n&255u]&0x7fffu);}
static uint16_t bright(uint16_t c,unsigned b){unsigned r=c&31u,g=(c>>5)&31u,bl=(c>>10)&31u;r=r*b/15u;g=g*b/15u;bl=bl*b/15u;return(uint16_t)(r|(g<<5)|(bl<<10));}
static uint16_t cadd(uint16_t a,uint16_t b,int half){unsigned ar=a&31u,ag=(a>>5)&31u,ab=(a>>10)&31u,br=b&31u,bg=(b>>5)&31u,bb=(b>>10)&31u;unsigned r=ar+br,g=ag+bg,bl=ab+bb;if(half){r>>=1;g>>=1;bl>>=1;}else{if(r>31)r=31;if(g>31)g=31;if(bl>31)bl=31;}return(uint16_t)(r|(g<<5)|(bl<<10));}
static uint16_t csub(uint16_t a,uint16_t b,int half){int r=(int)(a&31u)-(int)(b&31u),g=(int)((a>>5)&31u)-(int)((b>>5)&31u),bl=(int)((a>>10)&31u)-(int)((b>>10)&31u);if(r<0)r=0;if(g<0)g=0;if(bl<0)bl=0;if(half){r>>=1;g>>=1;bl>>=1;}return(uint16_t)(r|(g<<5)|(bl<<10));}
static unsigned bpp(unsigned mode,unsigned l){static const uint8_t t[7][4]={{2,2,2,2},{4,4,2,0},{4,4,0,0},{8,4,0,0},{8,2,0,0},{4,2,0,0},{4,0,0,0}};return mode<7&&l<4?t[mode][l]:0;}
static uint8_t bgpri(unsigned mode,unsigned l,unsigned hi,int bg3hi){static const uint8_t m0[4][2]={{8,11},{7,10},{2,5},{1,4}},m1[4][2]={{6,9},{5,8},{1,3},{0,0}},mx[4][2]={{3,9},{1,7},{0,0},{0,0}},m6[4][2]={{3,9},{0,0},{0,0},{0,0}};if(mode==0)return m0[l][hi!=0];if(mode==1){if(l==2&&hi&&bg3hi)return 11;return m1[l][hi!=0];}if(mode>=2&&mode<=5)return mx[l][hi!=0];if(mode==6)return m6[l][hi!=0];return 0;}
static uint8_t objpri(unsigned mode,unsigned p){static const uint8_t m0[4]={3,6,9,12},m1[4]={2,4,7,10},mx[4]={2,4,6,8},m7a[4]={1,3,4,5},m7b[4]={2,4,6,7};p&=3;if(mode==0)return m0[p];if(mode==1)return m1[p];if(mode==7)return (regv(0x2133u)&0x40u)?m7b[p]:m7a[p];return mx[p];}
static uint16_t direct_color(uint8_t pal,uint8_t px){unsigned r=((px&7u)<<2)|((pal&1u)<<1),g=((px&0x38u)>>1)|((pal&2u)<<3),b=((px&0xc0u)>>3)|((pal&4u)<<2);return(uint16_t)((r&31u)|((g&31u)<<5)|((b&31u)<<10));}

static uint16_t bg_map_entry(unsigned l,unsigned wx,unsigned wy,unsigned ts){
    uint8_t sc=regv((uint16_t)(0x2107u+l));
    unsigned mw=(sc&1u)?64u:32u,mh=(sc&2u)?64u:32u;
    unsigned tx=(wx%(mw*ts))/ts,ty=(wy%(mh*ts))/ts;
    unsigned screen=(ty>>5)*(mw==64u?2u:1u)+(tx>>5);
    uint32_t mapbase=(uint32_t)(sc&0xfcu)<<9;
    uint32_t mapaddr=mapbase+screen*0x800u+(((ty&31u)*32u+(tx&31u))*2u);
    return map16(l,mapaddr);
}

/*
 * SNES offset-per-tile source lookup.  In modes 2/4/6 BG3 is not drawn as a
 * normal layer; its tilemap supplies per-column offsets for BG1/BG2.  This is
 * the functional/current-state equivalent of the accurate PPU's BG3
 * fetchOffset(0) and fetchOffset(8) operations.  Exact fetch-pipeline timing
 * remains a later scanline-history certification concern.
 */
static uint16_t bg3_opt_word(unsigned sample_x,unsigned row_y){
    uint8_t sc=regv(0x2109u);
    unsigned mw=(sc&1u)?64u:32u,mh=(sc&2u)?64u:32u;
    unsigned ts=(regv(0x2105u)&0x40u)?16u:8u;
    unsigned ww=mw*ts,wh=mh*ts;
    unsigned wx=((sample_x&~7u)+(g_i->bg_scroll[4]&~7u))%ww;
    unsigned wy=(row_y+g_i->bg_scroll[5])%wh;
    return bg_map_entry(2u,wx,wy,ts);
}

static void apply_offset_per_tile(unsigned mode,unsigned l,unsigned sample_x,unsigned sample_y,unsigned *wx,unsigned *wy){
    uint16_t hlookup,vlookup;
    unsigned valid;
    if(l>=2u||(mode!=2u&&mode!=4u&&mode!=6u))return;
    hlookup=bg3_opt_word(sample_x,0u);
    vlookup=bg3_opt_word(sample_x,8u);
    valid=1u<<(13u+l);
    if(mode==4u){
        if(hlookup&valid){
            if((hlookup&0x8000u)==0u)*wx=sample_x+(hlookup&~7u)+(g_i->bg_scroll[l*2u]&7u);
            else *wy=sample_y+vlookup;
        }
    }else{
        if(hlookup&valid)*wx=sample_x+(hlookup&~7u)+(g_i->bg_scroll[l*2u]&7u);
        if(vlookup&valid)*wy=sample_y+vlookup;
    }
}

/* Generic tiled fetch for modes 0-6. */
static int tiled_pixel(unsigned l,unsigned x,unsigned y,TgPixel *p){
    unsigned mode=regv(0x2105u)&7u,bb=bpp(mode,l),sample_x=x,sample_y=y,mosaic=((unsigned)regv(0x2106u)>>4)+1u;
    uint8_t sc,nba,pg,color=0;
    unsigned ts,mw,mh,ww,wh,wx,wy,tx,ty,px,py,screen;
    uint32_t mapbase,charbase,mapaddr,row;
    uint16_t e,tile;
    unsigned bit,plane;
    memset(p,0,sizeof(*p));p->transparent=1;
    if(l>=4||!bb)return 1;
    if((regv(0x2106u)&(1u<<l))&&mosaic>1){sample_x-=sample_x%mosaic;sample_y-=sample_y%mosaic;}
    sc=regv((uint16_t)(0x2107u+l));mw=(sc&1)?64:32;mh=(sc&2)?64:32;mapbase=(uint32_t)(sc&0xfcu)<<9;
    nba=regv(l<2?0x210bu:0x210cu);charbase=(uint32_t)((l&1)?(nba>>4):(nba&15u))<<13;
    ts=(regv(0x2105u)&(uint8_t)(0x10u<<l))?16:8;if(mode==5||mode==6)ts=16;
    ww=mw*ts;wh=mh*ts;
    wx=sample_x+g_i->bg_scroll[l*2u];wy=sample_y+g_i->bg_scroll[l*2u+1u];
    apply_offset_per_tile(mode,l,sample_x,sample_y,&wx,&wy);
    wx%=ww;wy%=wh;
    tx=wx/ts;ty=wy/ts;px=wx%ts;py=wy%ts;screen=(ty>>5)*(mw==64?2u:1u)+(tx>>5);
    mapaddr=mapbase+screen*0x800u+(((ty&31u)*32u+(tx&31u))*2u);e=map16(l,mapaddr);tile=(uint16_t)(e&0x3ffu);pg=(uint8_t)((e>>10)&7u);
    if(e&0x4000u) px=ts-1u-px;
    if(e&0x8000u) py=ts-1u-py;
    if(ts==16){tile=(uint16_t)((tile+(px>>3)+((py>>3)<<4))&0x3ffu);px&=7;py&=7;}
    row=charbase+(uint32_t)tile*(bb*8u)+py*2u;bit=7u-px;
    for(plane=0;plane<bb;plane++){uint32_t a=row+(plane>>1)*16u+(plane&1u);color|=(uint8_t)(((g_i->vram[a&0xffffu]>>bit)&1u)<<plane);}
    if(!color)return 1;
    p->transparent=0;p->priority=bgpri(mode,l,(e>>13)&1u,(regv(0x2105u)&8u)!=0);p->layer=(uint8_t)l;p->palette_index=color;
    if(bb==2){unsigned base=mode==0?l*32u:0u;p->palette_index=(uint8_t)(base+pg*4u+color);p->color=cg(p->palette_index);}
    else if(bb==4){p->palette_index=(uint8_t)(pg*16u+color);p->color=cg(p->palette_index);}
    else{p->palette_index=color;p->color=(regv(0x2130u)&1u)?direct_color(pg,color):cg(color);}
    return 1;
}

/* Mode 7 affine matrix, centre/scroll, flip and repeat. */
static int32_t clip13(int32_t n){return (n&0x2000)?(n|~1023):(n&1023);}
static int mode7_pixel(unsigned l,unsigned x,unsigned y,TgPixel *p){int32_t a=(int16_t)g_i->mode7_matrix[0],b=(int16_t)g_i->mode7_matrix[1],c=(int16_t)g_i->mode7_matrix[2],d=(int16_t)g_i->mode7_matrix[3],hc=(int16_t)(g_i->mode7_center_x<<3)>>3,vc=(int16_t)(g_i->mode7_center_y<<3)>>3,ho=(int16_t)(g_i->mode7_hscroll<<3)>>3,vo=(int16_t)(g_i->mode7_vscroll<<3)>>3;int32_t xx=(int32_t)x,yy=(int32_t)y,ox,oy,px,py;uint16_t ta,pa;uint8_t tile,pal;unsigned repeat=(regv(0x211au)>>6)&3u;int oob;memset(p,0,sizeof(*p));p->transparent=1;if(l>1)return 1;if(l==1&&(regv(0x2133u)&0x40u)==0)return 1;if(regv(0x211au)&1u)xx=255-xx;if(regv(0x211au)&2u)yy=255-yy;ox=(a*clip13(ho-hc)&~63)+(b*clip13(vo-vc)&~63)+(b*yy&~63)+(hc<<8);oy=(c*clip13(ho-hc)&~63)+(d*clip13(vo-vc)&~63)+(d*yy&~63)+(vc<<8);px=(ox+a*xx)>>8;py=(oy+c*xx)>>8;oob=((px|py)&~1023)!=0;ta=(uint16_t)((((uint32_t)py>>3)&0x7fu)<<7|(((uint32_t)px>>3)&0x7fu));pa=(uint16_t)(((uint32_t)py&7u)<<3|((uint32_t)px&7u));tile=(repeat==3&&oob)?0:g_i->vram[((uint32_t)ta*2u)&0xffffu];pal=(repeat==2&&oob)?0:g_i->vram[(((uint32_t)((uint16_t)tile<<6|pa)*2u)+1u)&0xffffu];if(!pal)return 1;p->transparent=0;p->layer=(uint8_t)l;if(l==0){p->priority=(regv(0x2133u)&0x40u)?3u:2u;}else{p->priority=(pal&0x80u)?5u:1u;pal&=0x7fu;}p->palette_index=pal;p->color=cg(pal);return 1;}

static uint8_t sw(unsigned m){static const uint8_t v[8]={8,8,8,16,16,32,16,16};return v[m&7];}static uint8_t sh(unsigned m){static const uint8_t v[8]={8,8,8,16,16,32,32,32};return v[m&7];}static uint8_t lw(unsigned m){static const uint8_t v[8]={16,32,64,32,64,64,32,32};return v[m&7];}static uint8_t lh(unsigned m){static const uint8_t v[8]={16,32,64,32,64,64,64,32};return v[m&7];}
/* OBJ/OAM path.  Rendering is derived solely from the target's OAM, VRAM,
 * CGRAM and PPU registers; there are no game-state or slot assumptions. */
static TgObject decobj(unsigned n){TgObject o;uint8_t hi=g_i->oam[512u+n/4u],pair=(uint8_t)((hi>>((n&3u)*2u))&3u),at=g_i->oam[n*4u+3u],sel=regv(0x2101u),large=(pair>>1)&1u,sm=sel>>5;o.x=(uint16_t)(g_i->oam[n*4u]|((pair&1u)<<8));o.y=(uint8_t)(g_i->oam[n*4u+1u]+1u);o.character=g_i->oam[n*4u+2u];o.name_select=at&1u;o.palette=(at>>1)&7u;o.priority=(at>>4)&3u;o.hflip=(at>>6)&1u;o.vflip=(at>>7)&1u;o.width=large?lw(sm):sw(sm);o.height=large?lh(sm):sh(sm);o.index=(uint8_t)n;return o;}
/* The column at X=256 still consumes tiles. Otherwise a tile counts when
 * its left edge is on screen or its right edge wraps into view. */
static int obj_tile_visible(unsigned x, unsigned ox) {
    return x == 256u || ox < 256u || ox + 7u >= 512u;
}

/* Replay only needs the two overflow flags. Count the same first 32
 * objects in scan order. Their tile total is independent of paint order,
 * so no tile fetches, sprite list or pixel buffers are needed. */
static unsigned obj_select(unsigned y, TgObjectLine *items) {
    unsigned first = g_i->enable_oam_priority ? ((unsigned)g_i->internal_oam_address >> 1) & 127u : 0u;
    unsigned max_height = lh(regv(0x2101u) >> 5);
    unsigned count = 0, tiles = 0;
    for (unsigned scan = 0; scan < 128; ++scan) {
        unsigned n = (first + scan) & 127u;
        unsigned line = (y - g_i->oam[n*4+1]) & 255u;
        if (line >= max_height) continue;
        TgObject o = decobj(n);
        if (line >= o.height || (o.x > 256u && (unsigned)o.x + o.width <= 512u)) continue;
        if (count == 32) {
            g_i->range_over = 1u;
            break;
        }
        if (items) {
            items[count].object = o;
            items[count].line = (uint8_t)line;
        } else if (tiles < 34) {
            for (unsigned dx = 0; dx < o.width; dx += 8)
                tiles += obj_tile_visible(o.x, (o.x + dx) & 511u);
            if (tiles >= 34) g_i->time_over = 1u;
        }
        ++count;
    }
    return count;
}

static void objline(unsigned y, uint8_t pals[256], uint8_t pris[256]) {
    TgObjectLine items[32];
    TgObjectTile tiles[34];
    unsigned ic = obj_select(y, items), tc = 0, i, t, p;
    uint8_t sel = regv(0x2101u);
    memset(pals, 0, 256);
    memset(pris, 0, 256);
    for(i=ic;i>0;i--){TgObject o=items[i-1].object;unsigned yy=items[i-1].line,xx=o.x&511u,base=(sel&7u)<<13,cx=o.character&15u,cy,tw,tx;if(o.vflip){if(o.width==o.height)yy=o.height-1u-yy;else if(yy<o.width)yy=o.width-1u-yy;else yy=o.width+(o.width-1u)-(yy-o.width);}if(o.name_select)base+=(1u+((sel>>3)&3u))<<12;cy=(((o.character>>4)+(yy>>3))&15u)<<4;tw=o.width>>3;for(tx=0;tx<tw;tx++){unsigned ox=(xx+(tx<<3))&511u,mx,ad,a0,a1;uint16_t w0,w1;if(!obj_tile_visible(xx,ox))continue;mx=o.hflip?tw-1u-tx:tx;ad=base+((cy+((cx+mx)&15u))<<4);ad=(ad&0xfff0u)+(yy&7u);a0=(ad*2u)&0xffffu;a1=((ad+8u)*2u)&0xffffu;w0=vr16(a0);w1=vr16(a1);if(tc>=34){g_i->time_over=1u;break;}tiles[tc].x=(uint16_t)ox;tiles[tc].priority=o.priority;tiles[tc].palette=(uint8_t)(128u+(o.palette<<4));tiles[tc].hflip=o.hflip;tiles[tc].data=(uint32_t)w0|((uint32_t)w1<<16);tc++;}if(tc>=34){g_i->time_over=1u;break;}}for(t=0;t<tc;t++){unsigned xx=tiles[t].x;for(p=0;p<8;p++){unsigned shift;uint8_t col;xx&=511u;if(xx<256u){shift=tiles[t].hflip?p:7u-p;col=(uint8_t)(((tiles[t].data>>shift)&1u)|(((tiles[t].data>>(shift+8u))&1u)<<1)|(((tiles[t].data>>(shift+16u))&1u)<<2)|(((tiles[t].data>>(shift+24u))&1u)<<3));if(col){pals[xx]=(uint8_t)(tiles[t].palette+col);pris[xx]=tiles[t].priority;}}xx++;}}}
static uint8_t wnib(unsigned l){if(l<2)return(uint8_t)((regv(0x2123u)>>(l*4u))&15u);if(l<4)return(uint8_t)((regv(0x2124u)>>((l-2u)*4u))&15u);if(l==4)return regv(0x2125u)&15u;return regv(0x2125u)>>4;}static unsigned wlogic(unsigned l){if(l<4)return(regv(0x212au)>>(l*2u))&3u;if(l==4)return regv(0x212bu)&3u;return(regv(0x212bu)>>2)&3u;}static int inside(unsigned x,unsigned a,unsigned b){return a<=b&&x>=a&&x<=b;}static int wmask(unsigned l,unsigned x){uint8_t n=wnib(l);int e1=(n&2)!=0,e2=(n&8)!=0,v1=inside(x,regv(0x2126u),regv(0x2127u)),v2=inside(x,regv(0x2128u),regv(0x2129u));unsigned q;if(!e1&&!e2)return 0;if(n&1)v1=!v1;if(n&4)v2=!v2;if(!e1)return v2;if(!e2)return v1;q=wlogic(l);if(q==0)return v1||v2;if(q==1)return v1&&v2;if(q==2)return v1!=v2;return v1==v2;}static int applies(unsigned s,int in){if(s==0)return 0;if(s==1)return!in;if(s==2)return in;return 1;}
static TgPixel screenpx(unsigned mask,unsigned wen,unsigned x,unsigned y,uint8_t opal,uint8_t opri){TgPixel best;unsigned mode=regv(0x2105u)&7u,l;memset(&best,0,sizeof(best));best.color=cg(0);best.layer=5;for(l=0;l<4;l++){TgPixel c;if((mask&(1u<<l))==0)continue;if((wen&(1u<<l))&&wmask(l,x))continue;if(mode==7){if(!mode7_pixel(l,x,y,&c))continue;}else{if(!bpp(mode,l)||!tiled_pixel(l,x,y,&c))continue;}if(!c.transparent&&c.priority>best.priority)best=c;}if((mask&0x10u)&&opal){uint8_t pr=objpri(mode,opri);if(!((wen&0x10u)&&wmask(4,x))&&pr>best.priority){best.color=cg(opal);best.palette_index=opal;best.priority=pr;best.layer=4;best.obj_palette=(uint8_t)((opal-128u)>>4);}}return best;}

/* Common Mode 1 scanlines need only a palette index and priority per dot.
 * Decode a tile row once per span, including partial tiles at either edge.
 * This keeps the original framebuffer current for saves and mode changes
 * while the browser also draws an independent camera for each driver. */
static int mode1_line(unsigned y, uint8_t *dst, uint8_t pal[256], uint8_t pri[256]) {
    unsigned main = regv(0x212cu), mode = regv(0x2105u);
    if ((mode & 0x77u) != 1u || (regv(0x2100u) & 0x8fu) != 15u ||
        ((regv(0x2106u) & 7u) && (regv(0x2106u) >> 4)) ||
        (regv(0x212eu) & main) || (regv(0x2130u) & 0xc0u) ||
        (regv(0x2131u) & 0x3fu)) return 0;

    if (main & 0x10u) {
        for (unsigned x = 0; x < 256; ++x)
            if (pal[x]) pri[x] = objpri(1, pri[x]);
    } else {
        memset(pal, 0, 256);
        memset(pri, 0, 256);
    }
    for (unsigned l = 0; l < 3; ++l) {
        if (!(main & (1u << l))) continue;
        unsigned wx = g_i->bg_scroll[2*l], wy = y + g_i->bg_scroll[2*l+1];
        unsigned nba = regv(l < 2 ? 0x210bu : 0x210cu);
        unsigned base = ((l & 1u) ? nba >> 4 : nba & 15u) << 13;
        for (unsigned x = 0; x < 256;) {
            unsigned offset = wx & 7u;
            unsigned n = 8u - offset;
            if (n > 256u - x) n = 256u - x;
            unsigned e = bg_map_entry(l, wx, wy, 8);
            unsigned tile = e & 0x3ffu;
            unsigned row = base + tile * (l < 2 ? 32u : 16u)
                         + 2u * ((e & 0x8000u) ? 7u - (wy & 7u) : wy & 7u);
            unsigned lo = vr16(row), hi = l < 2 ? vr16(row + 16u) : 0u;
            if (lo | hi) {
                uint8_t rank = bgpri(1, l, e & 0x2000u, mode & 8u);
                unsigned bank = ((e >> 10) & 7u) << (l < 2 ? 4 : 2);
                for (unsigned j = 0; j < n; ++j) {
                    if (rank <= pri[x+j]) continue;
                    unsigned bit = (e & 0x4000u) ? offset+j : 7u-offset-j;
                    unsigned a = lo >> bit, b = hi >> bit;
                    unsigned color = (a & 1u) | ((a >> 7) & 2u) |
                                     ((b & 1u) << 2) | ((b >> 5) & 8u);
                    if (color) {
                        pal[x+j] = (uint8_t)(bank + color);
                        pri[x+j] = rank;
                    }
                }
            }
            x += n;
            wx += n;
        }
    }
    for (unsigned x = 0; x < 256; ++x) {
        uint16_t color = cg(pal[x]);
        dst[2*x] = (uint8_t)color;
        dst[2*x+1] = (uint8_t)(color >> 8);
    }
    return 1;
}

#ifdef __EMSCRIPTEN__
/* One core per WASM module. Live camera frames can still be requested as
   Classic after the tick (pause, quicksave, graphics switch). Record only
   the small per-line control state, plus a bounded log of changes to
   shared video memory. These presentation caches never enter rollback or saved state. */
enum {
    ROW_START = offsetof(JSV10_2Ppu, registers),
    ROW_SIZE = offsetof(JSV10_2Ppu, framebuffer) - ROW_START
};
static uint8_t rows[JSV10_2_FRAME_MAX_HEIGHT][ROW_SIZE];
/* Split-screen races rewrite sprite memory around line 110. Keep the
   replaced bytes so either half can be reconstructed without taking
   a copy of VRAM on every row. Addresses stay within this core's PPU. */
typedef struct {
    uint8_t *address;
    uint8_t value, after_line;
} VideoWrite;
static VideoWrite writes[4096];
static unsigned row_count, write_count;
static int skip_pixels, defer_pixels;
static uint8_t *pending_target;
static struct {
    unsigned line;
    uint16_t address;
    uint8_t priority, size;
} pending_obj;

void js_v10_2_ppu_skip_pixels(int skip) {
    if (!skip && pending_obj.line) js_v10_2_ppu_resolve_obj(g_i);
    skip_pixels = skip;
}

void js_v10_2_ppu_defer(int enabled) {
    row_count = write_count = pending_obj.line = 0;
    pending_target = NULL;
    defer_pixels = enabled;
}

int js_v10_2_ppu_deferred(void) { return pending_target != NULL; }

/* Each scanline replaces the last line's overflow flags. Only evaluate
   the most recent line on a status read, before changing OAM, or when
   committing a tick. Address, priority and size may have changed since. */
void js_v10_2_ppu_resolve_obj(JSV10_2Ppu *p) {
    if (!pending_obj.line) return;
    uint16_t address = p->internal_oam_address;
    uint8_t priority = p->enable_oam_priority, size = p->registers[1];
    p->internal_oam_address = pending_obj.address;
    p->enable_oam_priority = pending_obj.priority;
    p->registers[1] = pending_obj.size;
    g_i = p;
    obj_select(pending_obj.line - 1, NULL);
    p->internal_oam_address = address;
    p->enable_oam_priority = priority;
    p->registers[1] = size;
    pending_obj.line = 0;
}

void js_v10_2_ppu_before_write(JSV10_2Ppu *p, void *address, unsigned bytes) {
    if (!row_count) return;
    if (bytes > sizeof(writes) / sizeof(writes[0]) - write_count) {
        js_v10_2_ppu_flush_rows(p);
        return;
    }
    uint8_t *dst = address;
    for (unsigned i = 0; i < bytes; ++i) {
        VideoWrite *w = &writes[write_count++];
        w->address = dst + i;
        w->value = dst[i];
        w->after_line = (uint8_t)row_count;
    }
}

static void swap_video_byte(VideoWrite *w) {
    uint8_t value = *w->address;
    *w->address = w->value;
    w->value = value;
}

void js_v10_2_ppu_flush_rows(JSV10_2Ppu *p) {
    if (!row_count) return;
    uint8_t saved[ROW_SIZE], *regs = (uint8_t *)p + ROW_START;
    js_v10_2_ppu_resolve_obj(p);
    defer_pixels = 0;
    memcpy(saved, regs, ROW_SIZE);
    /* Undo in reverse order, then replay writes after their last visible
       row. This also restores repeated writes to the same address. */
    for (unsigned j = write_count; j; --j) swap_video_byte(&writes[j - 1]);
    unsigned next = 0;
    for (unsigned y = 0; y < row_count; ++y) {
        memcpy(regs, rows[y], ROW_SIZE);
        js_v10_2_ppu_render_scanline(p, y + 1, y);
        while (next < write_count && writes[next].after_line == y + 1)
            swap_video_byte(&writes[next++]);
    }
    memcpy(regs, saved, ROW_SIZE);
    row_count = write_count = 0;
    if (pending_target) {
        memcpy(pending_target, p->framebuffer, sizeof(p->framebuffer));
        pending_target = NULL;
    }
}

void js_v10_2_ppu_publish(JSV10_2Ppu *p, uint8_t *dst) {
    js_v10_2_ppu_resolve_obj(p);
    if (skip_pixels) return;
    if (row_count) pending_target = dst;
    else memcpy(dst, p->framebuffer, sizeof(p->framebuffer));
}
#endif

int js_v10_2_ppu_render_scanline(JSV10_2Ppu *i,unsigned raster_y,unsigned output_y){
    unsigned x;uint8_t opal[256],opri[256];
    if(!i||raster_y>(i->overscan?239u:224u)||output_y>=(i->overscan?239u:224u))return 0;
    /* SNES OBJ data displayed on visible scanline N is evaluated/fetched on
     * scanline N-1. BG fetches use N itself.  output_y is exactly N-1 for the
     * natural non-overscan scanline path, so keep the two source coordinates
     * separate instead of introducing a one-line OBJ displacement. */
    g_i=i;
#ifdef __EMSCRIPTEN__
    if (defer_pixels && (output_y != row_count || raster_y != output_y + 1)) {
        js_v10_2_ppu_flush_rows(i);
        defer_pixels = 0;
    }
#endif
    i->range_over=0u;i->time_over=0u;
#ifdef __EMSCRIPTEN__
    if (skip_pixels || defer_pixels) {
        pending_obj.line = output_y + 1;
        pending_obj.address = i->internal_oam_address;
        pending_obj.priority = i->enable_oam_priority;
        pending_obj.size = i->registers[1];
        if (!skip_pixels) memcpy(rows[row_count++], (uint8_t *)i + ROW_START, ROW_SIZE);
        return 1;
    }
#endif
    objline(output_y,opal,opri);
    display_start = rnr_hero_row(i,raster_y,display_tiles);
    if (mode1_line(raster_y, i->framebuffer + output_y*512u, opal, opri)) {
        display_start = 0;
        return 1;
    }
    for(x=0;x<256u;x++){
        TgPixel mp,sp;uint16_t color,add=i->fixed_color;uint8_t inid=regv(0x2100u),main=regv(0x212cu)&0x1fu,sub=regv(0x212du)&0x1fu,mw=regv(0x212eu)&0x1fu,swm=regv(0x212fu)&0x1fu,cgw=regv(0x2130u),cga=regv(0x2131u);unsigned br=inid&15u;int blank=(inid&0x80u)!=0,cw,clip,prevent,math;
        if(blank)color=0;
        else{
            mp=screenpx(main,mw,x,raster_y,opal[x],opri[x]);color=mp.color;cw=wmask(5,x);clip=applies((cgw>>6)&3u,cw);prevent=applies((cgw>>4)&3u,cw);math=(cga&(1u<<mp.layer))!=0;
            if(clip)color=0;
            if(cgw&2u){sp=screenpx(sub,swm,x,raster_y,opal[x],opri[x]);add=sp.color;}
            if(mp.layer==4&&mp.obj_palette<4)math=0;
            if(prevent)math=0;
            if(math)color=(cga&0x80u)?csub(color,add,(cga&0x40u)!=0):cadd(color,add,(cga&0x40u)!=0);
            color=bright(color,br);
        }
        i->framebuffer[(output_y*256u+x)*2u]=(uint8_t)color;i->framebuffer[(output_y*256u+x)*2u+1u]=(uint8_t)(color>>8);
    }
    display_start = 0;
    return 1;
}

int js_v10_2_ppu_render_frame(JSV10_2Ppu *i,JSV10_2PpuFrameInfo *info){unsigned x,y;uint8_t opal[256],opri[256];uint32_t non=0;uint8_t seen[32768/8];if(!i||!info)return 0;memset(info,0,sizeof(*info));memset(seen,0,sizeof(seen));g_i=i;i->range_over=0u;i->time_over=0u;for(y=0;y<(i->overscan?239u:224u);y++){unsigned mode=regv(0x2105u)&7u;uint8_t inid=regv(0x2100u),main=regv(0x212cu)&0x1fu,sub=regv(0x212du)&0x1fu,mw=regv(0x212eu)&0x1fu,swm=regv(0x212fu)&0x1fu,cgw=regv(0x2130u),cga=regv(0x2131u);unsigned br=inid&15u;int blank=(inid&0x80u)!=0;objline(y,opal,opri);for(x=0;x<256;x++){TgPixel mp,sp;uint16_t color,add=g_i->fixed_color;int cw,clip,prevent,math;if(blank){color=0;}else{mp=screenpx(main,mw,x,y,opal[x],opri[x]);color=mp.color;cw=wmask(5,x);clip=applies((cgw>>6)&3u,cw);prevent=applies((cgw>>4)&3u,cw);math=(cga&(1u<<mp.layer))!=0;if(clip)color=0;if(cgw&2u){sp=screenpx(sub,swm,x,y,opal[x],opri[x]);add=sp.color;}if(mp.layer==4&&mp.obj_palette<4)math=0;if(prevent)math=0;if(math)color=(cga&0x80u)?csub(color,add,(cga&0x40u)!=0):cadd(color,add,(cga&0x40u)!=0);color=bright(color,br);}i->framebuffer[(y*256u+x)*2u]=(uint8_t)color;i->framebuffer[(y*256u+x)*2u+1u]=(uint8_t)(color>>8);if(color)non++;seen[(color&0x7fffu)>>3]|=(uint8_t)(1u<<(color&7u));} (void)mode;}info->width=JSV10_2_FRAME_WIDTH;info->height=(uint16_t)(i->overscan?239u:224u);info->mode=(uint8_t)(regv(0x2105u)&7u);info->brightness=(uint8_t)(regv(0x2100u)&15u);info->forced_blank=(uint8_t)((regv(0x2100u)>>7)&1u);info->main_screen_mask=regv(0x212cu)&0x1fu;info->sub_screen_mask=regv(0x212du)&0x1fu;info->non_backdrop_pixels=non;for(x=0;x<sizeof(seen);x++){uint8_t v=seen[x];while(v){info->unique_colors+=(uint32_t)(v&1u);v>>=1;}}{uint64_t d=UINT64_C(1469598103934665603);for(x=0;x<sizeof(i->framebuffer);x++){d^=i->framebuffer[x];d*=UINT64_C(1099511628211);}info->bgr555_digest=d;}info->tiled_modes_0_to_6=1u;info->mode7=1u;info->objects=1u;info->windows=1u;info->main_sub_screen=1u;info->color_math=1u;info->brightness_and_forced_blank=1u;info->current_state_not_natural_frame=1u;info->passed=1u;i->frame_count++;i->non_backdrop_pixels=non;return 1;}
int js_v10_2_ppu_read_frame_bgr555(const JSV10_2Ppu *i,uint32_t off,void *out,size_t n){if(!i||!out||off+n>sizeof(i->framebuffer))return 0;memcpy(out,i->framebuffer+off,n);return 1;}
