// The USA cartridge uses the same scene for the title, player count and
// difficulty. Only the count scene has this combination of sprite masks.
export function countScreen(r) {
  return r[0x355]===12 && r[0x31b]===1 && !r[0x31c] && !r[0xbff] &&
    !r[0x14fe] && r[0x1501]===0x55 && r[0x1502]===0x55;
}

// Keep the original confirmation, sound and difficulty flow. Only two
// controller ports exist in the cartridge, even in a four-player room.
export function chooseCount(r, choice, pressed, locked) {
  const delta=pressed&0xa00?-1:pressed&0x500?1:0;
  if(delta && !locked) {
    choice=1+(choice-1+delta+4)%4;
    r[0x296]=1;
    r[0x13b6]=0;
  }
  r[0x13b8]=Number(choice>1);
  r[0x2c0]=0x84;
  r[0x2c1]=3;
  return choice;
}

// RnrMenus uses only byte fields. The header is count, current extra
// (zero-based car index or zero), phase and revision. Profiles follow in
// the order of menu_fields in rnr_mods.c. Bank zero protects the real P2.
export const menuSize=4+3*26;
export function menuMemory(m) {
  const start=m._rnr_menu();
  return m.HEAPU8.subarray(start,start+menuSize);
}
function profile(u,car) {
  const start=4+26*(car-1);
  return u.subarray(start,start+26);
}
function bcd(value) {
  return (value%10) | (Math.floor(value/10)%10)<<4;
}
function decimal(byte) {
  return 10*(byte>>4)+(byte&15);
}

export function creditMenus(c,u) {
  // Podium and pickup earnings are settled outside the original two
  // wallets. Restore them before the next native pit reads a balance.
  for(let car=2;car<c.nativeCount;car++) {
    const bank=profile(u,car), d=c.drivers[car-2];
    for(let i=0;i<4;i++) bank[19+i]=bcd(Math.floor(d.cash/100**i));
    bank[23]=d.points;
    bank[24]=bcd(d.total);
    bank[25]=bcd(Math.floor(d.total/100));
  }
}

export function finishTurn(c,u,car) {
  const p=profile(u,car), d=c.drivers[car-2];
  d.hero=p[0];
  d.model=p[2]===8?-1:p[2];
  d.paint=p[3];
  d.cash=0;
  for(let i=3;i>=0;i--) d.cash=100*d.cash+decimal(p[19+i]);
  d.levels=[...p.slice(4,8)];
  for(let i=0;i<3;i++) {
    const type=p[8+i]+(i===2?6:0);
    d.levels.push(Math.max(0,p[11+type]-1));
  }
}
