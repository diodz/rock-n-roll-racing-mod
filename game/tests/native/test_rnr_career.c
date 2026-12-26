/* No cartridge or generated core required. */
#include "rnr_career.h"
#include "rnr_inventory.h"
#include "rnr_tour.h"
#include <stdio.h>
#include <string.h>

#define CHECK(cond) do { if (!(cond)) { \
    fprintf(stderr, "career line %d: %s\n", __LINE__, #cond); return 1; \
} } while (0)

enum { OK = 0x8000, BACK = 0x80, RIGHT = 0x100, LEFT = 0x200 };
#define PRESS(index, key) CHECK(rnr_career_navigate(&c, &rules, index, key))

static int driver_choices(void) {
    RnrCareer c;
    RnrCareerRules rules;
    uint8_t ram[0x1000] = {0};
    rnr_career_rules(&rules,NULL,15);
    CHECK(!rules.hidden && rnr_career_player_limit(&rules) == 4);
    CHECK(rnr_career_hide(&rules,rnr_hero_bit(6)));
    CHECK(rnr_career_choice(&rules,0,6,1) == 7);
    CHECK(rnr_career_choice(&rules,0,6,-1) == 5);
    CHECK(rnr_career_choice(&rules,rnr_hero_bit(7),6,1) == 8);
    CHECK(!rnr_career_hide(&rules,0x7fff) && !rnr_career_hide(&rules,0x8000));
    CHECK(rules.hidden == rnr_hero_bit(6));
    CHECK(rnr_career_hide(&rules,0) && rnr_career_choice(&rules,0,6,1) == 6);
    rnr_career_rules(&rules,NULL,23);
    CHECK(rnr_career_hide(&rules,0x3fffff) && rnr_career_player_limit(&rules) == 1);
    CHECK(rnr_career_choice(&rules,0,0,1) == 22 && rnr_career_choice(&rules,0,0,-1) == 22);
    CHECK(rnr_career_choice(&rules,rnr_hero_bit(22),0,1) == 23);
    CHECK(!rnr_career_hide(&rules,UINT32_MAX));
    rnr_career_rules(&rules,NULL,24);
    CHECK(rnr_career_hide(&rules,0x7fffff) && rnr_career_player_limit(&rules) == 1);
    CHECK(rnr_career_choice(&rules,0,0,1) == 23 && rnr_career_choice(&rules,0,0,-1) == 23);
    CHECK(rnr_career_choice(&rules,rnr_hero_bit(23),0,1) == 24);
    CHECK(!rnr_career_hide(&rules,0xffffff) && !rnr_career_hide(&rules,0x1000000));
    CHECK(rnr_career_hide(&rules,rnr_hero_bit(23)) && rnr_career_choice(&rules,0,23,1) == 0);
    /* Late arrivals must also skip hidden cards and the first two players. */
    CHECK(rnr_career_hide(&rules,0x7fff | rnr_hero_bit(17)));
    rnr_career_init(&c,&rules);
    ram[0x29c] = 15;
    ram[0x29d] = 16;
    rnr_career_begin(&c,&rules,4,ram);
    CHECK(c.menus[0].choice == 18 && c.menus[1].choice == 18);
    PRESS(0,LEFT);
    CHECK(c.menus[0].choice == 23);
    PRESS(0,OK);
    PRESS(1,LEFT);
    CHECK(c.menus[1].choice == 22);
    PRESS(1,RIGHT);
    CHECK(c.menus[1].choice == 18 && rnr_career_valid(&c,&rules));
    c.menus[1].choice = 17;
    CHECK(!rnr_career_valid(&c,&rules) && !rnr_career_navigate(&c,&rules,1,OK));
    return 0;
}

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
    CHECK(!c.menu_count && !rnr_career_complete(&c,&rules,ram,0));
    ram[0x355] = 0x12;
    ram[0x356] = 6;
    ram[0xc39] = 2;
    ram[0xc3a] = 3;
    CHECK(!rnr_career_complete(&c,&rules,ram,0)); /* repeated first place */
    ram[0xc3c] = 1;
    p3->bonus = 5000;
    p3->cash += p3->bonus;
    CHECK(rnr_career_complete(&c,&rules,ram,0));
    CHECK(!rnr_career_complete(&c,&rules,ram,0));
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
    CHECK(!c.menu_count && rnr_career_complete(&c,&rules,ram,0));
    CHECK(p4->races == 1 && p4->cash == 9000);
    rnr_career_begin(&c,&rules,4,ram);
    CHECK(p4->model == 3 && c.menus[1].page == RNR_PAGE_GARAGE);
    CHECK(rnr_career_valid(&c,&rules));
    c.menus[1].choice = UINT32_MAX;
    CHECK(!rnr_career_valid(&c,&rules) && !rnr_career_navigate(&c,&rules,1,OK));
    return 0;
}

/* Every ordered loadout must keep three independent levels when P3/P4's
   temporary shop wallet is unpacked into their own career profile. */
static int wallet_kits(void) {
    RnrCareer career = {0};
    uint8_t menus[82] = {0}, *bank = menus + 56;
    uint8_t items[3], labels[3];
    unsigned total = 0;
    CHECK(rnr_charge_price_id(RNR_GRAPPLE) == 3);
    CHECK(rnr_charge_price_id(RNR_INFERNO) == 4);
    for (items[0] = 0; items[0] < RNR_EQUIPMENT_COUNT; ++items[0])
    for (items[1] = 0; items[1] < RNR_EQUIPMENT_COUNT; ++items[1])
    for (items[2] = 0; items[2] < RNR_EQUIPMENT_COUNT; ++items[2]) {
        if (!rnr_equip_valid(items)) continue;
        ++total;
        for (unsigned i = 0; i < 3; ++i) {
            bank[8+i] = (uint8_t)rnr_equip_encode(i,items[i]);
            labels[i] = (uint8_t)rnr_equip_encode(i,rnr_equip_label(items[i]));
        }
        for (unsigned i = 0; i < 3; ++i) {
            unsigned stock = rnr_kit_index(bank+8,1,items[i],0);
            unsigned shop = rnr_kit_index(labels,1,rnr_equip_label(items[i]),1);
            CHECK(stock < 8 && shop == rnr_equip_label(stock));
            bank[11+stock] = (uint8_t)(2*i+1);
        }
        rnr_career_finish_turn(&career,menus,3);
        for (unsigned i = 0; i < 3; ++i) CHECK(career.drivers[1].levels[4+i] == 2*i);
    }
    CHECK(total == 1320);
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
    /* Two boosts on separate buttons, with missiles on the third. The
       profile stores levels by button, the borrowed wallet by item ID. */
    bank[8] = 7;
    bank[9] = 6;
    bank[10] = 5; /* missile ID 3 in the third slot */
    bank[17] = 3;
    bank[14] = 5;
    rnr_career_finish_turn(&c,menus,2);
    CHECK(p3->levels[4] == 6 && p3->levels[5] == 2 && p3->levels[6] == 4);
    CHECK((rnr_career_pack(p3) >> 8) == (6u | 2u<<3 | 4u<<6));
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
    CHECK(rnr_career_complete(&c,&rules,ram,0));
    CHECK(p4->cash == 14000 && p4->points == 0 && p4->last_prize == 4000);
    CHECK(rnr_career_valid(&c,&rules));
    /* Both extra seats retire. P3 still scores third-place points,
       and even a custom fourth-place prize must be withheld. */
    const unsigned before3 = p3->cash, before4 = p4->cash, points3 = p3->points;
    c.entrants = 4;
    CHECK(rnr_career_complete(&c,&rules,ram,12));
    CHECK(p3->cash == before3 && p4->cash == before4 && !p3->last_prize && !p4->last_prize);
    CHECK(p3->points == points3 + 1 && p3->last_points == 1);
    p4->levels[0] = 4;
    CHECK(!rnr_career_valid(&c,&rules));
    p4->levels[0] = 1;
    p4->hero = 18;
    CHECK(!rnr_career_valid(&c,&rules));
    return 0;
}

static int tours(void) {
    RnrTour *t = &rnr_tour_state;
    RnrCareerRules rules;
    RnrCareer c;
    rnr_career_rules(&rules,NULL,23);
    rnr_career_init(&c,&rules);
    c.drivers[0].hero = 22;
    CHECK(rnr_career_valid(&c,&rules));
    CHECK(!rnr_tour_start(0,1) && !rnr_tour_start(1,0) && !rnr_tour_start(2,13) &&
          !rnr_tour_start(3,4) && rnr_tour_start(1,2));
    CHECK(rnr_tour_valid(t,23,-1));
    uint8_t ram[0x1000] = {0};
    ram[0x355] = 18;
    ram[0x356] = 6;
    t->humans = 4;
    t->phase = RNR_TOUR_GRID;
    t->drivers[2].hero = 22;
    CHECK(!rnr_tour_score(t,&c,ram,0)); /* unfinished permutation */
    memcpy(ram+0xc39, (uint8_t[]){0,2,1,3}, 4);
    CHECK(rnr_tour_score(t,&c,ram,0) && !rnr_tour_score(t,&c,ram,0));
    CHECK(t->races == 1 && t->leader == 1 && !t->winner && t->drivers[0].bonus == 0);
    CHECK(rnr_tour_valid(t,23,-1) && !rnr_tour_valid(t,22,-1));
    rnr_tour_finish(t,&c);
    CHECK(t->phase == RNR_TOUR_WAIT && !t->winner && c.champion == -1);
    /* Same points, same wins. Most recent finisher takes the cup. */
    ram[0xe07] = 0x90;
    ram[0xe08] = 0x99;
    t->phase = RNR_TOUR_GRID;
    memcpy(ram+0xc39, (uint8_t[]){1,3,0,2}, 4);
    CHECK(rnr_tour_score(t,&c,ram,0));
    CHECK(t->leader == 3 && t->drivers[2].points == 6 && t->drivers[0].points == 6);
    CHECK(t->drivers[2].bonus == 5000 && t->drivers[2].streak == 2);
    CHECK(c.drivers[0].cash == 25000 && c.drivers[0].last_bonus == 5000);
    CHECK(t->drivers[1].streak == 0 && t->drivers[3].bonus == 0);
    CHECK(ram[0xe07] == 0x40 && ram[0xe08] == 0 && ram[0xe09] == 1);
    CHECK(rnr_tour_valid(t,23,-1));
    rnr_tour_finish(t,&c);
    CHECK(t->winner == 3 && c.champion == 22 && rnr_tour_valid(t,23,22));
    RnrTour saved = *t;
    CHECK(rnr_tour_start(2,12) && !rnr_tour_valid(&saved,23,22));
    /* Longest possible chase: 11 wins for each car, then P4 wins.
       Only a human driver's streak produces a payout. */
    t->humans = 1;
    c.champion = -1;
    for (unsigned race = 0; race < 45; ++race) {
        for (unsigned i = 0; i < 4; ++i) ram[0xc39+i] = (uint8_t)((i+1+race)%4);
        t->phase = RNR_TOUR_GRID;
        CHECK(rnr_tour_score(t,&c,ram,0) && rnr_tour_valid(t,23,-1));
        rnr_tour_finish(t,&c);
        CHECK(t->winner == (race == 44 ? 4u : 0u));
        CHECK(rnr_tour_valid(t,23,c.champion));
    }
    CHECK(t->drivers[0].bonus > 0 && !t->drivers[1].bonus && !t->drivers[2].bonus &&
          !t->drivers[3].bonus && t->drivers[3].wins == 12);
    CHECK(rnr_tour_start(1,3));
    t->humans = 4;
    t->phase = RNR_TOUR_GRID;
    memcpy(ram+0xc39,(uint8_t[]){0,1,2,3},4);
    CHECK(rnr_tour_score(t,&c,ram,0) && t->drivers[2].streak == 1);
    rnr_tour_finish(t,&c);
    t->phase = RNR_TOUR_GRID;
    CHECK(rnr_tour_score(t,&c,ram,12) && !t->drivers[2].streak);
    CHECK(t->drivers[2].points == 2 && !t->drivers[2].bonus);
    CHECK(rnr_tour_start(0,0) && !t->winner && !t->races);
    return 0;
}

int main(void) {
    if (driver_choices() || garage() || wallet_kits() || bank_and_rules() || tours()) return 1;
    puts("PASS selectable driver masks, wrapping, capacity and late arrivals");
    puts("PASS four-seat career, garage, menu banks and settlement");
    puts("PASS points cup, win chase, podium streaks and standings validation");
    return 0;
}
