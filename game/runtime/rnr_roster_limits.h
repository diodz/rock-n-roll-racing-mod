#ifndef RNR_ROSTER_LIMITS_H
#define RNR_ROSTER_LIMITS_H

/* Custom IDs follow the stock drivers in pack order. Keep these bounds
   shared by the asset loader and the standalone career validator. */
enum { RNR_HEROES = 7, RNR_PLANETS = 6, RNR_RIP = 13, RNR_SHRED = 14, RNR_ROSTER = 15 };
#define RNR_CUSTOM_LIMIT 9u
#define RNR_ROSTER_LIMIT (RNR_ROSTER + RNR_CUSTOM_LIMIT)

#endif
