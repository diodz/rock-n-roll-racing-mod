/* Original Chile Central scenery. Each stamp is a small, transparent
   pixel-art diorama in projected map space, drawn behind all race objects.
   Only the presentation machine sees these pixels. */
#include "rnr_chile.h"
#include <string.h>

enum { CITY=1, PORT, VALLEY, PASS, TOUR };
enum { TOWER, METRO, CABLE, CERROS, MUELLE, VINA, CAMPO, LAGUNA, CUMBRES, BANDERA, COUNT };
enum { W=96, H=56 };
typedef uint32_t Stamp[H][W];
static Stamp art[COUNT];

/* The drawing helpers take RGB. Output is little-endian RGBA. */
enum {
    INK=0x182038, SHADE=0x34345a, WHITE=0xfffbdf, SKY=0xa6eaff, GLASS=0x477faf,
    BLUE=0x20519a, RED=0xe73e43, GOLD=0xffbd39, CLAY=0xb14a39, SUN=0xff9050,
    PINE=0x18494a, LEAF=0x4d9042, LIME=0xbcd754, SAND=0xebae63, ICE=0x86c9e6
};
static void box(Stamp a, int x, int y, int w, int h, unsigned c) {
    uint32_t rgba = 0xff000000u | (c & 0xff) << 16 | (c & 0xff00) | (c >> 16);
    for (int j=y; j<y+h; ++j) if ((unsigned)j < H)
        for (int i=x; i<x+w; ++i) if ((unsigned)i < W) a[j][i]=rgba;
}

static void flag(Stamp a, int x, int y) {
    box(a,x,y,2,21,INK);
    box(a,x,y,1,20,WHITE);
    box(a,x+1,y,18,12,INK);
    box(a,x+1,y,17,5,WHITE);
    box(a,x+1,y,6,5,BLUE);
    box(a,x+3,y+1,2,3,WHITE);
    box(a,x+2,y+2,4,1,WHITE);
    box(a,x+1,y+5,17,6,RED);
}

static void ridge(Stamp a, int x, int y, int height) {
    for (int i=0; i<height; ++i) {
        int w=i*5/4, cut=(i*3/5)%6;
        box(a,x-w-1,y+i,2*w+3,1,INK);
        box(a,x-w,y+i,w+1,1,0x967c9d);
        box(a,x+1,y+i,w,1,0x484d7b);
        box(a,x-i/3,y+i,cut+1,1,0x657aab);
        if (i<height/3+3) {
            box(a,x-w,y+i,w-i/4+1,1,WHITE);
            box(a,x-i/4,y+i,w/2,1,ICE);
            if(i>height/4)box(a,x-w+2,y+i,cut+1,1,0x967c9d);
        }
        if(i<height/2)box(a,x+w/2,y+i,1+i/3,1,ICE);
    }
}

static void andes(Stamp a) {
    ridge(a,68,12,22);
    ridge(a,24,16,18);
    ridge(a,48,4,30);
    for (int i=0; i<11; ++i) {
        int h=5+(i*7)%9;
        box(a,6+8*i,41-h,9,h,0x42446d);
        box(a,6+8*i,41-h,9,2,0x6f7599);
    }
}

static void base(Stamp a, unsigned top, unsigned rim) {
    for(int i=-10;i<=10;++i) {
        int w=47-(i<0?-i:i)*3;
        box(a,48-w,43+i,2*w,1,i>7?INK:rim);
        if(i<7)box(a,49-w,43+i,2*w-3,1,top);
    }
}

static void tree(Stamp a, int x, int y, int h) {
    box(a,x-1,y-7,2,8,INK);
    for (int i=0;i<h;++i) {
        int w=1+(i*4/h);
        box(a,x-w,y-h+i-3,2*w+1,1,PINE);
        box(a,x-w,y-h+i-3,w+1,1,i%5?LEAF:LIME);
    }
}

static void tower(Stamp a) {
    andes(a);
    base(a,0x576383,0x394468);
    for(int i=0;i<7;i++){
        int x=10+i*11,y=24+((i*11)%13);
        box(a,x,y,12,42-y,INK);
        box(a,x+1,y+1,8,40-y,GLASS);
        for(int j=y+2;j<40;j+=3)box(a,x+2,j,6,1,j%2?SKY:GOLD);
    }
    /* The flared, open glass crown of Gran Torre Santiago. */
    for(int y=1;y<46;y++){
        int w=y<5?6:(y<13?7:8);
        box(a,47-w,y,2*w+2,1,INK);
        box(a,48-w,y,2*w,1,y%3?BLUE:0x376591);
        box(a,48-w,y,w+2,1,y%3?0x5db8da:GLASS);
        box(a,49-w,y,1,1,WHITE);
        box(a,47,y,2,1,y%3?SKY:0x4687ab);
    }
    box(a,43,1,10,2,INK);
    box(a,43,4,10,1,SKY);
    box(a,35,45,24,2,INK);
    for(int i=0;i<4;i++)tree(a,14+i*7,45+i,9+i);
    flag(a,67,26);
}

static void metro(Stamp a) {
    base(a,0x8891a1,SHADE);
    /* Santiago Metro's three diamonds and a red city bus. */
    box(a,22,23,3,21,INK);
    box(a,23,23,1,21,WHITE);
    box(a,7,10,34,17,INK);
    box(a,8,11,32,15,RED);
    for(int i=-5;i<=5;i++){
        int w=4-(i<0?-i:i)*4/5;
        for(int j=0;j<3;j++)box(a,14+9*j-w,18+i,2*w+1,1,WHITE);
    }
    box(a,33,28,54,16,INK);
    box(a,34,29,51,12,RED);
    box(a,35,28,48,2,WHITE);
    box(a,34,37,51,2,WHITE);
    for(int i=0;i<7;i++)box(a,35+7*i,31,6,5,i==0?SKY:SHADE);
    for(int x=42;x<82;x+=32){
        box(a,x,40,6,5,INK);
        box(a,x+2,41,2,2,GLASS);
    }
    tree(a,60,28,16);
}

static void cable(Stamp a) {
    base(a,LEAF,PINE);
    for(int i=0;i<21;i++){
        box(a,56-i,20+i,2*i+10,1,i%4?PINE:LEAF);
        box(a,56-i,20+i,i+3,1,i%4?LEAF:LIME);
    }
    /* Cerro San Cristóbal and the twin lines of the teleférico. */
    box(a,58,15,7,5,INK);
    box(a,59,5,4,11,WHITE);
    box(a,57,8,8,2,WHITE);
    box(a,58,13,6,3,WHITE);
    box(a,60,2,3,3,WHITE);
    for(int i=0;i<76;i++)box(a,7+i,32-i/4,1,2,INK);
    for(int i=0;i<3;i++){
        int x=10+i*26,y=32-i*6;
        box(a,x+5,y-2,2,6,INK);
        box(a,x,y+2,12,10,INK);
        box(a,x+1,y+3,10,8,i==0?RED:i==1?GOLD:BLUE);
        box(a,x+2,y+4,8,4,SKY);
        box(a,x+5,y+4,1,4,SHADE);
    }
    tree(a,82,44,15);
}

static void casita(Stamp a,int x,int y,unsigned wall,unsigned roof) {
    box(a,x,y,17,14,INK);
    box(a,x+1,y,15,13,wall);
    box(a,x+13,y,3,13,roof);
    for(int i=0;i<5;i++){
        box(a,x-1+i,y-i,19-i*2,1,INK);
        box(a,x+i,y-i,16-i*2,1,roof);
    }
    box(a,x+1,y+1,12,1,WHITE);
    for(int i=2;i<12;i+=6){
        box(a,x+i,y+4,4,6,WHITE);
        box(a,x+i+1,y+5,2,4,INK);
    }
}

static void cerros(Stamp a) {
    base(a,0x887388,SHADE);
    for(int i=0;i<30;i++)box(a,27-i/2,12+i,38+i,1,SHADE);
    casita(a,28,8,0x51ccbf,BLUE);
    casita(a,47,10,GOLD,CLAY);
    casita(a,14,19,0xff6556,CLAY);
    casita(a,32,21,0x7ccaf0,BLUE);
    casita(a,6,32,0x57cd92,PINE);
    casita(a,24,34,GOLD,CLAY);
    casita(a,72,28,0xf3708e,CLAY);
    /* Ascensor, paired rails on a steep stone embankment. */
    for(int i=0;i<34;i++){
        int x=45+i/2;
        box(a,x,47-i,14,1,INK);
        box(a,x+2,47-i,10,1,i%3?SHADE:CLAY);
        box(a,x+2,47-i,1,1,WHITE);
        box(a,x+10,47-i,1,1,WHITE);
    }
    box(a,50,25,15,13,INK);
    box(a,51,26,13,10,RED);
    box(a,51,25,13,2,WHITE);
    for(int i=0;i<3;i++)box(a,52+i*4,28,3,4,SKY);
    tree(a,42,47,10);
}

static void muelle(Stamp a) {
    base(a,0x28a6bd,BLUE);
    for(int i=0;i<12;i++)box(a,9+i*6,42+(i*7)%6,5,1,i%2?WHITE:SKY);
    /* A blue port crane and a launch with a striped hull. */
    box(a,65,13,6,30,INK);
    for(int y=13;y<39;y+=6)box(a,66,y,3,5,GOLD);
    for(int i=0;i<37;i++)box(a,46+i,8+i/4,1,3,BLUE);
    box(a,47,10,1,13,INK);
    box(a,46,23,4,2,INK);
    box(a,61,12,12,6,GOLD);
    box(a,62,13,5,3,INK);
    box(a,57,40,20,4,INK);
    flag(a,29,13);
    box(a,22,29,22,9,WHITE);
    for(int i=0;i<4;i++)box(a,24+i*5,31,3,4,BLUE);
    for(int i=0;i<8;i++)box(a,11+i,37+i,44-2*i,1,i<2?RED:INK);
    box(a,21,45,23,1,WHITE);
}

static void vines(Stamp a) {
    base(a,SAND,CLAY);
    for(int k=0;k<5;k++)for(int i=0;i<6;i++){
        int x=27+13*k-3*i,y=29+3*i;
        box(a,x+2,y,2,6,INK);
        box(a,x,y-2,7,5,PINE);
        box(a,x,y-3,7,3,k%2?LEAF:0x759e32);
        box(a,x+1,y-3,4,1,LIME);
        box(a,x+3,y,2,2,0x902957);
    }
}

static void vina(Stamp a) {
    vines(a);
    for(int i=0;i<3;i++)tree(a,12+6*i,33,15+i*3);
    box(a,28,17,52,15,INK);
    box(a,29,18,50,13,WHITE);
    for(int i=0;i<8;i++) {
        box(a,26+i,18-i,56-2*i,1,i%2?CLAY:SUN);
        int x=31+6*i;
        box(a,x,22,4,9,SHADE);
        box(a,x+1,21,2,1,SHADE);
        box(a,x+1,23,2,8,INK);
    }
    box(a,48,8,11,23,WHITE);
    box(a,51,12,5,5,INK);
    box(a,51,23,5,8,CLAY);
    for(int i=0;i<6;i++)box(a,46+i,9-i,15-i*2,1,i%2?CLAY:SUN);
    tree(a,83,38,23);
}

static void laguna(Stamp a) {
    andes(a);
    base(a,0x33bacc,BLUE);
    for(int i=0;i<12;i++)box(a,9+i*6,42+(i*5)%7,5,1,i%2?SKY:WHITE);
    /* Portillo's long yellow hotel above Laguna del Inca. */
    box(a,10,24,64,18,INK);
    box(a,11,26,62,14,GOLD);
    box(a,11,24,62,2,WHITE);
    box(a,56,19,17,21,SUN);
    box(a,56,18,18,2,WHITE);
    for(int i=0;i<12;i++)for(int y=i<9?28:22;y<39;y+=4)
        box(a,13+i*5,y,3,2,i%4?BLUE:INK);
    flag(a,74,19);
}

static void create_art(void) {
    tower(art[TOWER]);
    metro(art[METRO]);
    cable(art[CABLE]);
    cerros(art[CERROS]);
    muelle(art[MUELLE]);
    vina(art[VINA]);
    vines(art[CAMPO]);
    for(int i=0;i<4;i++)tree(art[CAMPO],27+12*i,25,12+(i%3)*4);
    flag(art[CAMPO],77,12);
    laguna(art[LAGUNA]);
    andes(art[CUMBRES]);
    base(art[CUMBRES],SKY,GLASS);
    for(int i=0;i<6;i++)tree(art[CUMBRES],14+13*i,42+i%3,10+i%3*4);
    flag(art[CUMBRES],44,24);
    base(art[BANDERA],LEAF,PINE);
    tree(art[BANDERA],28,42,16);
    tree(art[BANDERA],69,46,22);
    flag(art[BANDERA],42,21);
}

int rnr_chile_prepare(RnrRaster *r, const char *course) {
    static int ready;
    if(!ready) {
        create_art();
        ready=1;
    }
    /* Match the authored layout name independently of the round or slot.
       Renamed and built-in courses get a tour of all four regions. */
    static const char *const names[]={"Santiago","Valparaiso","Valle de Colchagua","Portillo"};
    static const uint8_t ramps[][4][3]={
        {{16,20,44},{111,73,110},{247,145,97},{255,239,184}},
        {{ 9,24,50},{ 23,99,135},{ 76,210,193},{255,245,198}},
        {{19,23,40},{ 66,99, 58},{211,163, 66},{255,246,192}},
        {{ 9,16,47},{ 63,95,142},{152,207,238},{247,255,255}}
    };
    int region=TOUR;
    for(int i=0;course && i<4;i++)if(!strcmp(course,names[i]))region=i+1;
    rnr_raster_grade(r,ramps[region==TOUR?0:region-1],4);
    return region;
}

/* Replace only New Mojave's flat desert and scattered debris. The raised
   road, walls, hazards and pickup clones use separate strips or depth. */
static void ground(RnrRaster *r, int region, int left, int top) {
    static const uint32_t colors[][4]={
        {0x805c79,0x906880,0x664866,0xae7f91}, /* city paving */
        {0x1b769d,0x1f7fa6,0x14658b,0x54b5c7}, /* Pacific */
        {0x8c733b,0xb08b47,0x465c33,0x798942}, /* vineyard rows */
        {0x91b5da,0x9abce1,0x7599cb,0xe1f6ff}  /* snow */
    };
    enum { SIZE=128 };
    static uint32_t pattern[4][SIZE][SIZE];
    int id=region==TOUR?0:region-1;
    if(!pattern[id][0][0]){
        for(int y=0;y<SIZE;y++)for(int x=0;x<SIZE;x++){
            int u=(x+4*y)&63, v=(4*y-x)&63;
            unsigned i;
            if(region==PORT){
                int wave=(x+((y/8)*39)+((y/32)*27))&63;
                i=(y%8==1 && wave<13)?3:(y%8==2 && wave<19)?2:((y+wave/15)&7)<4;
            }else if(region==VALLEY){
                i=u<11?2:u<27?(v%32<6?2:3):u<45;
            }else if(region==PASS){
                int ice=(x+((y/16)*45))&63, h=y&15;
                i=h==5 && ice<12?3:h==6 && ice<19?2:((x+4*y)&127)<64;
            }else{
                i=u<3 || v<3?2:u<5 || v<5?3:((x+4*y)&64)!=0;
            }
            unsigned c=colors[id][i];
            pattern[id][y][x]=0xff000000u | (c&255)<<16 | (c&0xff00) | (c>>16);
        }
    }
    for(int y=-(top&7);y<r->height;y+=8){
        for(int x=-(left&7);x<r->width;x+=8){
            unsigned wx=left+x, wy=top+y;
            if(wx<3072 && wy<912){
                const uint8_t *p=r->ram+0x10000+192*(wy/8)+2*(wx/32);
                unsigned strip=p[0]+256*p[1];
                if(strip>10 && (strip<4800 || strip>4984)){
                    /* The cliff strips also contain plain ground tiles. */
                    if(strip>=0x2800)continue;
                    const uint8_t *ref=r->ram+0x15dc0+strip;
                    unsigned offset=ref[0]+256*ref[1];
                    if(offset>=6064)continue;
                    const uint8_t *tile=r->ram+0x189c0+offset+2*((wx/8)&3);
                    if((tile[0]+256*(tile[1]&3))!=462)continue;
                }
            }
            for(int j=y<0?0:y;j<y+8 && j<r->height;j++){
                const uint32_t *line=pattern[id][(j+top)&127];
                for(int i=x<0?0:x;i<x+8 && i<r->width;i++){
                    int k=j*r->width+i;
                    if(r->depth[k]!=5)continue;
                    r->output[k]=line[(i+left)&127];
                    rnr_overlay_cell(r,k,0,UINT16_MAX);
                }
            }
        }
    }
}

/* Road strips are 32x8. A landmark needs three consecutive clear strips on
   each row. Check the whole stamp, even when only one corner is in view,
   so approaching and departing players see the same unbroken silhouette. */
static int clear(const uint8_t *ram, int x, int y) {
    if(x<0 || y<0 || x+3>96 || y+7>114)return 0;
    for(int j=0;j<7;j++)for(int i=0;i<3;i++){
        const uint8_t *p=ram+0x3500+(y+j)*192+(x+i)*2;
        if(p[0] || p[1])return 0;
    }
    return 1;
}

static void stamp(RnrRaster *r, Stamp a, int x, int y) {
    for(int j=y<0?-y:0;j<H && y+j<r->height;j++){
        int row=(y+j)*r->width+x;
        for(int i=x<0?-x:0;i<W && x+i<r->width;i++){
            int k=row+i;
            if(!a[j][i] || r->depth[k]>=8)continue; /* bridges and pickups */
            r->output[k]=a[j][i];
            rnr_overlay_cell(r,k,0,UINT16_MAX);
        }
    }
}

void rnr_chile_draw(RnrRaster *r, int region, int left, int top) {
    static const uint8_t sights[][6]={
        {TOWER,CABLE,METRO,BANDERA,CABLE,METRO},
        {CERROS,MUELLE,CERROS,BANDERA,MUELLE,CERROS},
        {VINA,CAMPO,CAMPO,BANDERA,VINA,CAMPO},
        {LAGUNA,CUMBRES,CUMBRES,BANDERA,CUMBRES,CUMBRES},
        {TOWER,CERROS,VINA,LAGUNA,CABLE,MUELLE}
    };
    ground(r,region,left,top);
    const uint8_t *ram=r->ram;
    unsigned start=ram[0x1f42],cell=start;
    int placed=0;
    struct {int x,y,sight;} spots[32];
    /* Use the actual successor table. Reversing the race or moving the
       start in the editor keeps the first landmark beside the grid. */
    for(int n=0;cell<64 && n<64;n++){
        int col=48+6*((int)(cell%8)-(int)(cell/8));
        int row=11+6*(int)(cell%8+cell/8);
        if(!(n%2)){
            int sight=sights[region-1][n/2%6];
            int type=ram[0x1b00+16*cell];
            int slope=(type==5 || type==22)?-1:1;
            /* Alternate banks. At the port grid, use the foreground so
               the houses stay clear of the HUD and adjacent hairpin. */
            int near=n?(n/2)%2:region==PORT;
            static const int grid_offsets[]={1,0,2,-1};
            for(int j=0;j<8;j++){
                int dx=n?2-j%4:grid_offsets[j%4],below=(j<4)==near;
                int a=col-2+(slope>0)+(below?-1:1)*slope*dx;
                int b=row+(below?8+(slope<0)-dx:-13-(slope<0)+dx);
                if(!clear(ram,a,b))continue;
                int i=0;
                for(;i<placed;i++){
                    int gap=sight==spots[i].sight?8:4;
                    int u=spots[i].x-a,v=spots[i].y-b;
                    if(u>-gap && u<gap && v>-10 && v<10)break;
                }
                if(i<placed)continue;
                spots[placed].x=a;
                spots[placed].y=b;
                spots[placed++].sight=sight;
                int x=32*a-left,y=8*b-top;
                if(x<r->width && x>-W && y<r->height && y>-H)
                    stamp(r,art[sight],x,y);
                break;
            }
        }
        cell=ram[0xa99+cell];
        if(cell==start)break;
    }
}
