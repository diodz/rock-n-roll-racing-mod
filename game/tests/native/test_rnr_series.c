#include "rnr_mods.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define CHECK(cond) do { if (!(cond)) { \
    fprintf(stderr, "series line %d: %s\n", __LINE__, #cond); exit(EXIT_FAILURE); \
} } while (0)

static JSV10_2Machine machine;
static RnrMods mods;

/* RNS1 square with four flat sides. The pickup in cell 8 uses x=166, y=17. */
static const uint8_t valid[] = {
    'R','N','S','1',1,3, 240,2,7, 11,4,8, 37,1,9,
    240,3,16,1,1,1,3,'C','u','p',
    1,2,3,4,12,20,28,36,35,34,33,32,24,16,8,0,
    2,3,4,12,20,28,36,35,34,33,32,24,16,8,0,
    20,0,1,2,3,2,1,0, 35,2,1, 166,0,17,2
};

static int stub(const uint8_t *store, const RnrCourse *c, const RnrCourseLayout *layout) {
    return store && c->id == 240 && layout->start == 1 && layout->offset == 1;
}

static void parser(void) {
    CHECK(!rnr_mods_set(&mods, 255, 100) && rnr_series_index(0) == -1);
    CHECK(rnr_series_set(valid, sizeof valid, valid, stub));
    const RnrCourse *c = rnr_series_course(240);
    CHECK(c && !strcmp(c->name,"Cup") && c->pickups[0].x == 166 && c->pickups[0].y == 17);
    CHECK(!rnr_series_course(241) && !rnr_series_course(496) && rnr_series_course(37));
    CHECK(rnr_series_index(8) == 2 && rnr_series_race(12)->track == 240);
    for (size_t i = 0; i < sizeof valid; ++i) CHECK(!rnr_series_set(valid, i, valid, stub));
    CHECK(!rnr_series_set(valid, sizeof valid, NULL, stub));
    CHECK(!rnr_series_set(NULL, 1, valid, stub));
    CHECK(!rnr_series_set(valid, RNR_SERIES_BYTES+1, valid, stub));
    uint8_t data[2*sizeof valid];
    memcpy(data, valid, sizeof valid);
    CHECK(!rnr_series_set(data, sizeof data, valid, stub));
    memcpy(data + sizeof valid, valid + 15, sizeof valid - 15);
    data[4] = 2;
    CHECK(!rnr_series_set(data, sizeof data - 15, valid, stub)); /* duplicate IDs */
    const uint8_t edits[][2] = {
        {0,0},{4,9},{5,0},{5,13},{6,241},{6,239},{7,0},{7,10},{8,11},
        {15,37},{15,248},{16,10},{17,65},{18,65},{19,65},{20,33},{21,32},
        {22,' '},{23,'"'},{25,0},{41,3},{55,35},{59,1},{63,20},{64,1},
        {65,7},{66,167},{67,2},{68,114},{69,5}
    };
    for (size_t i = 0; i < sizeof edits / sizeof edits[0]; ++i) {
        memcpy(data, valid, sizeof valid);
        data[edits[i][0]] = edits[i][1];
        CHECK(!rnr_series_set(data, sizeof valid, valid, stub));
    }
    /* An invalid replacement cannot damage the active schedule. */
    CHECK(rnr_series_race(0)->world == 7 && !strcmp(c->name, "Cup"));
    CHECK(rnr_mods_set(&mods, 255, 100));
    CHECK(!rnr_mods_set(&mods, 240, 100));
}

static void step(unsigned bank, unsigned pc, unsigned width) {
    machine.cpu.pbr = (uint8_t)bank;
    machine.cpu.pc = (uint16_t)pc;
    machine.cpu.p = (uint8_t)width;
    rnr_mods_before_step(&mods, &machine);
}

static void race(void) {
    uint8_t *r = machine.wram;
    unsigned narrow = JS_P_M | JS_P_X;
    r[0xbff] = 2;
    r[0x299] = 1;
    r[0x29b] = 3;
    machine.cpu.a = r[0x13bf] = 4;
    step(0x80,0x80a2,narrow);
    step(0x80,0x80b3,narrow);
    CHECK(machine.cpu.a == 4 && r[0x13bf] == 4);
    step(0x80,0x80b7,narrow);
    CHECK(r[0x13bf] == 240 && r[0x1f40] == 2 && r[0x1f42] == 1 && r[0x1f43] == 1);
    CHECK(r[0x299] == 1 && r[0x29b] == 3);
    step(0x80,0xc1fb,narrow);
    CHECK(machine.cpu.x == 2);
    step(0x80,0xc204,narrow);
    CHECK(machine.cpu.a == 2);
    r[0x29b] = 4;
    step(0x80,0x80c4,narrow);
    step(0x80,0x80a2,narrow);
    machine.cpu.a = 0xaa02;
    machine.scheduler.nmi_pending = 1;
    step(0x80,0x80b3,narrow);
    CHECK(machine.cpu.a == 0xaa02);
    machine.scheduler.nmi_pending = 0;
    step(0x80,0x80b3,narrow);
    CHECK(machine.cpu.a == 0xaa0b && r[0x13bf] == 11);
    step(0x80,0x80b7,narrow);
    CHECK(r[0x1f40] == 4);
    step(0x80,0xc25b,narrow);
    CHECK(machine.cpu.x == 3);
    step(0x92,0xe5f5,narrow);
    CHECK(machine.cpu.y == 3);
    r[0x29b] = 5;
    step(0x80,0x80c4,narrow);
    step(0x80,0x80a2,narrow);
    step(0x80,0x80b7,narrow);
    CHECK(r[0x13bf] == 37 && r[0x1f40] == 1 && r[0x299] == 1 && r[0x29b] == 5);
    step(0x80,0x8cb9,narrow);
    CHECK(machine.cpu.y == 4);
    step(0x80,0x8923,0);
    CHECK(machine.cpu.a == 4);
    machine.cpu.a = 1;
    step(0x92,0xf4e9,0);
    CHECK(machine.cpu.a == 4);
    step(0x80,0x80c4,narrow);
    CHECK(!mods.series_round && !mods.series_busy);
    r[0x255] = 1; /* attract mode */
    r[0x13bf] = 6;
    step(0x80,0x80a2,narrow);
    step(0x80,0x80b7,narrow);
    step(0x80,0x80c4,narrow);
    CHECK(!mods.series_round && !mods.series_busy);
    CHECK(r[0x13bf] == 6);
    CHECK(rnr_series_set(NULL,0,NULL,NULL));
    CHECK(!rnr_series_course(240) && !rnr_series_race(0) && rnr_series_index(1) == -1);
    CHECK(!rnr_mods_set(&mods,255,100) && rnr_mods_set(&mods,37,100));
    for (unsigned i = 0; i < 6; ++i)
        CHECK(rnr_series_planet(0,i) == i && rnr_series_planet(i+1,0) == i);
    CHECK(rnr_series_planet(10,0) == 3 && rnr_series_planet(11,255) == 0);
}

static void long_series(void) {
    uint8_t data[6+3*12] = {'R','N','S','1',0,12};
    uint8_t *r = machine.wram;
    unsigned narrow = JS_P_M | JS_P_X;
    r[0x255] = 0;
    r[0xbff] = 1;
    for (unsigned i = 0; i < 12; ++i) {
        data[6+3*i] = (uint8_t)(i+1);
        data[7+3*i] = (uint8_t)(i%9+1);
        data[8+3*i] = (uint8_t)(i%11);
    }
    CHECK(rnr_series_set(data,sizeof data,valid,stub));
    CHECK(rnr_mods_set(&mods,255,100));
    for (unsigned i = 0; i < 12; ++i) {
        r[0x29b] = (uint8_t)(i%8);
        step(0x80,0x80a2,narrow);
        CHECK(mods.series_busy && mods.series_round == i);
        step(0x80,0x80b3,narrow);
        step(0x80,0x80b7,narrow);
        CHECK(r[0x13bf] == i+1 && r[0x1f40] == i%9+1);
        CHECK(rnr_mods_set(&mods,255,110));
        machine.scheduler.nmi_pending = 1;
        step(0x80,0x80c4,narrow);
        CHECK(mods.series_busy && mods.series_round == i);
        machine.scheduler.nmi_pending = 0;
        step(0x80,0x80c4,narrow);
        step(0x80,0x80c4,narrow);
        CHECK(!mods.series_busy && mods.series_round == (i+1)%12);
    }
    mods.series_round = 5;
    r[0x31b] = 1;
    step(0x81,0xac96,narrow);
    CHECK(!mods.series_round);
}

int main(int argc, char **argv) {
    parser();
    race();
    long_series();
    if (argc == 3) {
        static uint8_t store[RNR_LIBRARY_SIZE], data[RNR_SERIES_BYTES+1];
        FILE *file = fopen(argv[1], "rb");
        CHECK(file && fread(store, 1, sizeof store, file) == sizeof store);
        fclose(file);
        CHECK(rnr_library_init(store));
        file = fopen(argv[2], "rb");
        CHECK(file);
        size_t n = fread(data, 1, sizeof data, file);
        fclose(file);
        CHECK(rnr_series_set(data, n, store, rnr_track_check_course));
    }
    return 0;
}
