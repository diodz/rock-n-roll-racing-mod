// The cartridge has two wallets. Keep extra drivers alongside the host's
// snapshot, leaving the adjacent SNES fields and the ROM untouched.
// Preserve the seven original IDs in saves. Rivals follow in podium order.
export const heroes=['Snake Sanders','Cyberhawk','Ivanzypher','Katarina Lyons','Jake Badlands','Tarquinn','Olaf',
  'Viper Mackay','Grinder X19','Ragewortt','Roadkill Kelly','Butcher Icebone','J.B. Slash','Rip','Shred'];
const originalAbilities=['Acceleration + speed','Acceleration + jump','Jump + speed','Jump + cornering',
  'Acceleration + cornering','Speed + cornering','Accel + speed + jump + cornering'];
const bonusIds=[0,1,2,3,4,5,6,0,1,2,3,4,5,1,4];
export const abilities=bonusIds.map(i=>originalAbilities[i]);
export const models=['Battle Trak','Havac','Dirt Devil','Marauder','Air Blade'];
export const prices=[110000,130000,18000,18000,70000];
export const planets=['Chem VI','Drakonis','Bogmire','New Mojave','NHO','Inferno'];
export const lengths=[8,10,12,14,14,14];
const targets=[10,16,25,28,28,28];
const parts=['Engine','Tires','Armor','Suspension'];
const costs=[[40000,70000,110000],[30000,50000,70000],[24000,48000,64000],[20000,40000,60000]];
const equipment=[[3,5,6],[4,5,6],[1,2,7],[1,2,7],[3,0,6]];
const names=['Bear Claw Mine','VK Plasma Rifle',"BF’s Slipsauce",'Rogue Missile','Sundog Beam',
  'K.OS Scatterpack','Lightning Nitro','Locust Jump Jets'];
const charges=[20000,14000,20000,20000,20000,24000,24000,6000];
const prizes=[10000,7000,4000,0];

// Read the validated kind-5 payload once. The native game handles vehicle
// physics, AI, all native shops and P1/P2 payouts. The browser mirrors only
// what the extra wallets and the late-join garage need.
export function readGameplay(m,rom) {
  const p=m._rnr_gameplay?.();
  if(!p) return undefined;
  const bytes=m.HEAPU8.subarray(p,p+152);
  if(bytes.length!==152) throw Error('Incomplete gameplay settings.');
  const dollars=(start,n)=>Array.from(bytes.subarray(start,start+n),v=>v*1000);
  const bonuses=bonusIds.map((base,id)=>{
    const values=bytes.subarray(55+4*id,59+4*id);
    if(values.every((n,j)=>n===rom[0xabed+7*j+base])) return null;
    const rows=['Speed','Accel','Jump','Turn'].flatMap((name,j)=>values[j]?[name+' +'+values[j]]:[]);
    return rows.length?rows:['No bonuses'];
  });
  return {
    startingCash:bytes[0]*1000, prizes:dollars(1,4), prices:dollars(5,5),
    costs:Array.from({length:4},(_,i)=>dollars(10+3*i,3)), charges:dollars(22,8),
    targets:Array.from(bytes.subarray(121,127)), bonuses
  };
}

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

const shifts=[0,2,4,6,8,11,14];
const levels=()=>[0,0,0,0,0,0,0];
const fresh=gameplay=>({hero:-1,model:-1,cash:gameplay?.startingCash??20000,levels:levels(),wins:0,races:0,points:0,total:0,
  bonus:0,last:null});
const cursor=(driver,i)=>({page:driver.hero<0?'hero':driver.model<0?'cars':'garage',
  choice:driver.hero<0?i+2:0,confirm:false,message:''});
export const newCareer=gameplay=>({drivers:[fresh(gameplay),fresh(gameplay)],menus:null,round:null,entrants:0,
  ...(gameplay?{gameplay}:{})});
export const pack=driver=>driver.levels.reduce((v,n,i)=>v|(n<<shifts[i]),0);
export const money=n=>'$'+n.toLocaleString('en-US');

export function inventory(round,driver) {
  // A new player joining on a later planet must still be able to buy a car.
  const stock=round.planet<2?[2,3,4]:round.planet<4?[3,4,0]:[4,0,1];
  return driver.model<0 ? [...new Set([2,3,...stock])] : stock;
}
export function partList(d,gameplay) {
  const items=[];
  for(let i=0;i<7;i++) {
    if(i===1 && d.model<2 || i===3 && d.model===1) continue;
    const type=i<4?null:equipment[d.model][i-4];
    const level=d.levels[i], max=i<4?3:6;
    const price=level===max ? null : i<4 ? (gameplay?.costs??costs)[i][level]
      : (gameplay?.charges??charges)[type];
    const name=i<4 ? parts[i] : names[type];
    items.push({i,name,level,max,price});
  }
  return items;
}

export function beginRound(c,seats,ram) {
  const planet=Math.min(ram[0x299],5);
  c.round={planet,division:ram[0x29a]?'B':'A',race:ram[0x29b]+1,target:(c.gameplay?.targets??targets)[planet]};
  c.entrants=seats;
  c.preGrid=true;
  c.menus=null;
  resizeRound(c,seats,ram);
  for(const d of c.drivers) d.bonus=0;
}

// Only committed picks reserve a driver. Two people can preview the same
// portrait, but the second confirm must never silently take a different one.
export function heroOwner(c,index,hero) {
  const original=c.round?.originalHeroes?.indexOf(hero) ?? -1;
  if(original>=0) return original+1;
  // A driver who left the shop can rejoin with the same car and wallet.
  const other=1-index;
  return c.drivers[other].hero===hero ? other+3 : 0;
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
