// Pre-migration behavioral oracle for the low-level cartridge and pack tests.
// No browser bundle imports this file. Production gameplay is in rnr_career.c.
import {heroes,prices,money,inventory,partList,heroOwner} from '../web/career.js';
export * from '../web/career.js';
// Only the first three places get a native podium card. A fourth-place
// payout also applies in solo mode, unless the original driver quit.
export function fourthPrize(ram,seats,gameplay) {
  const amount=gameplay?.prizes[3];
  if(!amount || ram[0x355]!==0x12 || ram[0x356]!==6) return;
  // Match rnr_roster_career. A solo continuation can use P2's controls.
  const count=ram[0xbff];
  if((count!==1 && count!==2) || ram[0x255] || ram[0x31c] || ram[0xf0e] || (count===2 && ram[0x33b])) return;
  const ranks=ram.subarray(0xc39,0xc3d), car=ranks.indexOf(3);
  if(car<0 || car>=(count===1?1:seats) || ranks.some(v=>v>3) || new Set(ranks).size!==4) return;
  if(car<2 && ram[0xe1c+car]) return;
  return 'P'+(ram[0x33b]?2:car+1)+'   4TH   +'+money(amount);
}

const targets=[10,16,25,28,28,28];
const prizes=[10000,7000,4000,0];

const shifts=[0,2,4,6,8,11,14];
const levels=()=>[0,0,0,0,0,0,0];
const fresh=gameplay=>({hero:-1,model:-1,cash:gameplay?.startingCash??20000,levels:levels(),wins:0,races:0,points:0,total:0,
  bonus:0,last:null});
const cursor=(driver,i)=>({page:driver.hero<0?'hero':driver.model<0?'cars':'garage',
  choice:driver.hero<0?i+2:0,confirm:false,message:''});
export const newCareer=gameplay=>({drivers:[fresh(gameplay),fresh(gameplay)],menus:null,round:null,entrants:0,
  ...(gameplay?{gameplay}:{})});
export const pack=driver=>driver.levels.reduce((v,n,i)=>v|(n<<shifts[i]),0);
export function beginRound(c,seats,ram) {
  const planet=Math.min(ram[0x299],5);
  c.round={planet,division:ram[0x29a]?'B':'A',race:ram[0x29b]+1,target:(c.gameplay?.targets??targets)[planet]};
  c.entrants=seats;
  c.preGrid=true;
  c.menus=null;
  resizeRound(c,seats,ram);
  for(const d of c.drivers) d.bonus=0;
}

function availableHero(c,index,choice,delta) {
  const n=heroes.length;
  let id=(choice+n)%n;
  while(heroOwner(c,index,id)) id=(id+delta+n)%n;
  return id;
}
export function resizeRound(c,seats,ram) {
  if(!c.preGrid) return;
  // Restoring from an older save can resume directly in the shop.
  if(ram) c.round.originalHeroes=[ram[0x29c],ram[0x29d]];
  c.entrants=seats;
  const native=c.nativeCount || 2;
  // Older saves kept the last preview on the driver after Back.
  c.menus?.forEach((m,i)=>{if(m.page==='hero') c.drivers[i].hero=-1;});
  c.menus=c.drivers.slice(0,seats-2).map((d,i)=>
    i+2<native?{page:'ready',native:true}:c.menus?.[i] || cursor(d,i));
  c.menus.forEach((m,i)=>{
    if(m.page==='hero') m.choice=availableHero(c,i,m.choice,1);
  });
  if(c.menus.every(m=>m.page==='ready')) c.menus=null;
}
export function completeRound(c,ram) {
  // Only the finalized podium has a complete permutation, including DNFs.
  if(!c.entrants || ram[0x355]!==0x12 || ram[0x356]!==6) return false;
  const ranks=[...ram.subarray(0xc39,0xc3d)];
  if(ranks.some(rank=>rank>3) || new Set(ranks).size!==4) return false;
  for(let i=2;i<c.entrants;i++) {
    const d=c.drivers[i-2], rank=ranks[i];
    // The quit flags at $0E1C and $0E1D belong only to the original pair.
    // Neither extra driver has a native quit option.
    const prize=(c.gameplay?.prizes??prizes)[rank], points=[4,2,1,0][rank];
    d.cash+=prize;
    d.total+=points;
    d.points+=points;
    d.wins+=Number(rank===0);
    d.races++;
    d.last={rank,prize,points,bonus:d.bonus};
  }
  c.entrants=0;
  c.preGrid=false;
  return true;
}

// Each driver's own directional pad and confirm/back buttons operate their
// shop. A held throttle cannot buy an item or confirm two screens.
export function navigate(c,index,pressed) {
  const menu=c.menus?.[index], d=c.drivers[index];
  if(!menu || menu.native || !(pressed & 0x8f80)) return false;
  const go=(page,choice=0)=>Object.assign(menu,{page,choice,message:'',confirm:false});
  const {page,choice}=menu;
  const cars=inventory(c.round,d), parts=d.model<0?[]:partList(d,c.gameplay);
  const delta=pressed&0xa00?-1:pressed&0x500?1:0;
  const back=pressed&0x80;
  if(page==='ready') {
    if(back) go('garage');
    return !!back;
  }
  if(back) {
    if(menu.confirm) go(page,choice);
    else if(page==='parts' || page==='cars' && d.model>=0) go('garage');
    else if(page==='cars') {
      go('hero',d.hero);
      d.hero=-1;
    }
    return true;
  }
  if(delta) {
    if(page==='hero') go(page,availableHero(c,index,choice+delta,delta));
    else {
      const n={cars:cars.length,garage:3,parts:parts.length+1}[page];
      go(page,(choice+delta+n)%n);
    }
    return true;
  }
  if(!(pressed & 0x8000)) return false;
  if(page==='hero') {
    if(heroOwner(c,index,choice)) return false;
    d.hero=choice;
    go('cars',index);
  } else if(page==='garage') {
    go(['ready','parts','cars'][choice]);
    if(c.menus.every(m=>m.page==='ready')) c.menus=null;
  } else {
    if(page==='parts' && choice===parts.length) {go('garage');return true;}
    const model=cars[choice], item=parts[choice];
    const price=page==='cars'?(c.gameplay?.prices??prices)[model]:item.price;
    if(page==='cars' && d.model===model) menu.message='Already in your garage';
    else if(price===null) menu.message='Fully upgraded';
    else if(price>d.cash) menu.message='Need '+money(price-d.cash)+' more';
    else if(!menu.confirm) {
      menu.confirm=true;
      menu.message=page==='cars' && d.model>=0?'Replace car and lose parts?':'Confirm '+money(price)+'?';
    } else {
      d.cash-=price;
      if(page==='cars') {
        d.model=model;
        d.levels=levels();
        go('garage');
      } else {
        d.levels[item.i]++;
        go('parts',choice);
        menu.message='Installed '+item.name;
      }
    }
  }
  return true;
}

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
