/* No cartridge or generated core required. */
#include "rnr_career.h"
#include <stdio.h>
#include <string.h>

#define CHECK(cond) do { if (!(cond)) { \
    fprintf(stderr, "career line %d: %s\n", __LINE__, #cond); return 1; \
} } while (0)

enum { OK = 0x8000, BACK = 0x80, RIGHT = 0x100, LEFT = 0x200 };
#define PRESS(index, key) CHECK(rnr_career_navigate(&c, &rules, index, key))

static int garage(void) {
    RnrCareer c;
    RnrCareerRules rules;
    uint8_t ram[0x1000] = {0};
    RnrCareerDriver *p3 = &c.drivers[0], *p4 = &c.drivers[1];
    rnr_career_rules(&rules, NULL, 18);
    rnr_career_init(&c,&rules);
    ram[0x29d] = 1;
    rnr_career_begin(&c,&rules,4,ram);
    CHECK(rnr_career_valid(&c,&rules));
    CHECK(c.menu_count == 2 && c.race == 1 && c.target == 10);
    PRESS(0,LEFT);
    CHECK(c.menus[0].choice == 17);
    PRESS(0,RIGHT);
    PRESS(0,RIGHT);
    CHECK(c.menus[0].choice == 3 && c.menus[1].choice == 3);
    PRESS(0,OK);
    CHECK(!rnr_career_navigate(&c,&rules,1,OK));
    PRESS(0,BACK);
    PRESS(1,OK);
    PRESS(0,LEFT);
    PRESS(0,OK);
    CHECK(p3->hero == 2 && p4->hero == 3);
    PRESS(0,OK);
    CHECK(c.menus[0].confirm && c.menus[0].value == 18000 && p3->cash == 20000);
    PRESS(0,BACK);
    CHECK(!c.menus[0].confirm && p3->model == -1);
    PRESS(0,OK);
    PRESS(0,OK);
    PRESS(1,OK);
    PRESS(1,OK);
    CHECK(p3->model == 2 && p4->model == 3 && p3->cash == 2000 && p4->cash == 2000);
    PRESS(1,RIGHT);
    PRESS(1,OK);
    PRESS(1,OK);
    CHECK(c.menus[1].message == RNR_MSG_NEED && c.menus[1].value == 38000);
    PRESS(1,BACK);
    PRESS(0,OK);
    PRESS(1,OK);
    CHECK(!c.menu_count && !rnr_career_complete(&c,&rules,ram));
    ram[0x355] = 0x12;
    ram[0x356] = 6;
    ram[0xc39] = 2;
    ram[0xc3a] = 3;
    CHECK(!rnr_career_complete(&c,&rules,ram)); /* repeated first place */
    ram[0xc3c] = 1;
    p3->bonus = 5000;
    p3->cash += p3->bonus;
    CHECK(rnr_career_complete(&c,&rules,ram));
    CHECK(!rnr_career_complete(&c,&rules,ram));
    CHECK(p3->cash == 17000 && p3->points == 4 && p3->wins == 1 && p3->last_bonus == 5000);
    CHECK(p4->cash == 9000 && p4->total == 2 && p4->races == 1);
    rnr_career_begin(&c,&rules,4,ram);
    CHECK(!p3->bonus);
    PRESS(0,RIGHT);
    PRESS(0,OK);
    PRESS(0,LEFT);
    PRESS(0,LEFT);
    PRESS(0,OK);
    PRESS(0,OK);
    CHECK(rnr_career_pack(p3) == (1u<<14) && p3->cash == 11000);
    CHECK(p4->cash == 9000 && rnr_career_pack(p4) == 0);
    p3->cash = 990000;
    for (unsigned i = 0; i < 6; ++i) {
        PRESS(0,OK);
        PRESS(0,OK);
    }
    CHECK(c.menus[0].message == RNR_MSG_FULL && p3->levels[6] == 6 && p3->cash == 960000);
    PRESS(0,BACK);
    PRESS(0,LEFT);
    PRESS(0,OK);
    PRESS(0,OK);
    CHECK(c.menus[0].message == RNR_MSG_OWNED);
    PRESS(0,LEFT);
    PRESS(0,OK);
    CHECK(c.menus[0].message == RNR_MSG_REPLACE);
    PRESS(0,OK);
    CHECK(p3->cash == 890000 && p3->model == 4 && rnr_career_pack(p3) == 0);
    rnr_career_resize(&c,&rules,3,NULL);
    CHECK(c.menu_count == 1);
    PRESS(0,OK);
    CHECK(!c.menu_count && rnr_career_complete(&c,&rules,ram));
    CHECK(p4->races == 1 && p4->cash == 9000);
    rnr_career_begin(&c,&rules,4,ram);
    CHECK(p4->model == 3 && c.menus[1].page == RNR_PAGE_GARAGE);
    CHECK(rnr_career_valid(&c,&rules));
    c.menus[1].choice = UINT32_MAX;
    CHECK(!rnr_career_valid(&c,&rules) && !rnr_career_navigate(&c,&rules,1,OK));
    return 0;
}

static int bank_and_rules(void) {
    uint8_t ram[0x1000] = {0}, gameplay[152] = {0}, menus[82] = {0};
    uint8_t *bank = menus + 30;
    const uint8_t credit[] = {0,0x50,0x34,1,9,0x53,1};
    const uint8_t profile[] = {4,0,2,5,3,1,0,2,1,2,1};
    RnrCareer c;
    RnrCareerRules rules;
    RnrCareerDriver *p3 = &c.drivers[0], *p4 = &c.drivers[1];
    gameplay[0] = 50;
    gameplay[4] = 4;
    gameplay[8] = 16;
    gameplay[10] = 24;
    gameplay[126] = 13;
    rnr_career_rules(&rules,gameplay,18);
    rnr_career_init(&c,&rules);
    CHECK(p3->cash == 50000 && p4->cash == 50000);
    c.native_count = 3;
    memset(menus+4,42,26);
    memcpy(bank,profile,sizeof(profile));
    bank[12] = 2;
    bank[13] = 4;
    bank[18] = 7;
    p3->cash = 1345000;
    p3->points = 9;
    p3->total = 153;
    rnr_career_credit(&c,menus);
    CHECK(!memcmp(bank+19,credit,sizeof(credit)));
    for (unsigned i = 4; i < 30; ++i) CHECK(menus[i] == 42);
    p3->cash = 0;
    rnr_career_finish_turn(&c,menus,2);
    CHECK(p3->cash == 1345000 && p3->paint == 5 && p3->hero == 4 && p3->model == 2);
    CHECK(p3->levels[0] == 3 && p3->levels[3] == 2 && p3->levels[4] == 1 &&
          p3->levels[5] == 3 && p3->levels[6] == 6);
    ram[0x299] = 5;
    ram[0x29c] = 3;
    rnr_career_begin(&c,&rules,4,ram);
    CHECK(c.target == 13 && c.menus[1].choice == 5);
    CHECK(!rnr_career_navigate(&c,&rules,0,BACK));
    PRESS(1,OK);
    PRESS(1,OK);
    PRESS(1,OK);
    CHECK(p4->model == 3 && p4->cash == 34000);
    PRESS(1,RIGHT);
    PRESS(1,OK);
    PRESS(1,OK);
    PRESS(1,OK);
    CHECK(p4->cash == 10000 && p4->levels[0] == 1);
    PRESS(1,BACK);
    PRESS(1,OK);
    CHECK(!c.menu_count);
    ram[0x355] = 0x12;
    ram[0x356] = 6;
    for (unsigned i = 0; i < 4; ++i) ram[0xc39+i] = (uint8_t)i;
    CHECK(rnr_career_complete(&c,&rules,ram));
    CHECK(p4->cash == 14000 && p4->points == 0 && p4->last_prize == 4000);
    CHECK(rnr_career_valid(&c,&rules));
    p4->levels[0] = 4;
    CHECK(!rnr_career_valid(&c,&rules));
    p4->levels[0] = 1;
    p4->hero = 18;
    CHECK(!rnr_career_valid(&c,&rules));
    return 0;
}

int main(void) {
    if (garage() || bank_and_rules()) return 1;
    puts("PASS four-seat career, garage, menu banks and settlement");
    return 0;
}
