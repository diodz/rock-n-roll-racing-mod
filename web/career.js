import {bonusUnits,maxDrivers,talentNames} from './characters.js';

// Names, labels and prices for the current presentation.
// Preserve the seven original IDs in saves. Rivals follow in podium order.
export const heroes=['Snake Sanders','Cyberhawk','Ivanzypher','Katarina Lyons','Jake Badlands','Tarquinn','Olaf',
  'Viper Mackay','Grinder X19','Ragewortt','Roadkill Kelly','Butcher Icebone','J.B. Slash','Rip','Shred'];
const bonusNames=['Speed','Accel','Jump','Turn'];
const units=Object.values(bonusUnits);
const originalAbilities=[[1,0],[1,2],[2,0],[2,3],[1,3],[0,3],[1,0,2,3]];
const bonusIds=[0,1,2,3,4,5,6,0,1,2,3,4,5,1,4];
export const abilities=bonusIds.map(i=>originalAbilities[i].map(j=>bonusNames[j]+' +1'));
const bonusLabel=(i,n)=>bonusNames[i]+' +'+(n/units[i]);

export function driverBonuses(gameplay,id){
  const edited=gameplay?.bonuses?.[id];
  if(!edited)return abilities[id];
  // Older career hashes include these exact raw strings. Convert only for display.
  return edited.map(row=>{
    const [label,n]=row.split(' +');
    const i=bonusNames.indexOf(label);
    return i<0 ? row : bonusLabel(i,n);
  });
}
// The editor always shows the base 15 separately. Only the active game's
// worker (and the offline garage window) extends these arrays.
export function setCharacters(pack){
  heroes.length=abilities.length=15;
  const portraits=[];
  if(!pack?.length)return portraits;
  const bytes=new DataView(pack.buffer,pack.byteOffset,pack.byteLength);
  for(let pos=12;pos<pack.length;){
    if(pos+12>pack.length)throw Error('Incomplete asset pack.');
    const kind=bytes.getUint32(pos,true),id=bytes.getUint32(pos+4,true),length=bytes.getUint32(pos+8,true);
    pos+=12;
    if(pos+length>pack.length)throw Error('Incomplete asset entry.');
    if(kind===6){
      if(id!==heroes.length || id>=15+maxDrivers || length<2110)throw Error('Invalid driver entry.');
      heroes.push(new TextDecoder().decode(pack.subarray(pos,pos+15)).trimEnd());
      const rows=bonusNames.flatMap((_,j)=>{
        const n=pack[pos+26+j];
        return n?[bonusLabel(j,n)]:[];
      });
      const ability=(pack[pos+25]&127)>>4;
      if(ability>=talentNames.length)throw Error('Invalid driver ability.');
      if(ability){
        // A legacy garage card has room for four rows, including the ability.
        if(rows.length===4)rows[0]+=' · '+rows.pop();
        rows.push(talentNames[ability]);
      }
      abilities.push(rows.length?rows:['No bonuses']);
      const hd=!!(pack[pos+25]&128);
      if(hd && length<2110+8192)throw Error('Incomplete HD portrait.');
      portraits.push({planet:new TextDecoder().decode(pack.subarray(pos+15,pos+25)).trimEnd(),
        face:pack.slice(pos+30,pos+2110),
        hd:hd?pack.slice(pos+length-8192,pos+length):null});
    }
    pos+=length;
  }
  return portraits;
}
export const models=['Battle Trak','Havac','Dirt Devil','Marauder','Air Blade'];
export const prices=[110000,130000,18000,18000,70000];
export const planets=['Chem VI','Drakonis','Bogmire','New Mojave','NHO','Inferno'];
export const lengths=[8,10,12,14,14,14];
const parts=['Engine','Tires','Armor','Suspension'];
const costs=[[40000,70000,110000],[30000,50000,70000],[24000,48000,64000],[20000,40000,60000]];
const equipment=[[3,5,6],[4,5,6],[1,2,7],[1,2,7],[3,0,6]];
const names=['Bear Claw Mine','VK Plasma Rifle',"BF’s Slipsauce",'Rogue Missile','Sundog Beam',
  'K.OS Scatterpack','Lightning Nitro','Locust Jump Jets'];
const charges=[20000,14000,20000,20000,20000,24000,24000,6000];

// Display data for pit labels, podium cards and older journal verification.
// The compiled rules and driver balances are authoritative.
export function readGameplay(m,rom) {
  const p=m._rnr_gameplay?.();
  if(!p) return undefined;
  const bytes=m.HEAPU8.subarray(p,p+152);
  if(bytes.length!==152) throw Error('Incomplete gameplay settings.');
  const dollars=(start,n)=>Array.from(bytes.subarray(start,start+n),v=>v*1000);
  const bonuses=bonusIds.map((base,id)=>{
    const values=bytes.subarray(55+4*id,59+4*id);
    if(values.every((n,j)=>n===rom[0xabed+7*j+base])) return null;
    const rows=bonusNames.flatMap((name,j)=>values[j]?[name+' +'+values[j]]:[]);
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
    const type=i<4?null:(d.equipment??equipment[d.model])[i-4];
    const level=d.levels[i], max=i<4?3:6;
    const price=level===max ? null : i<4 ? (gameplay?.costs??costs)[i][level]
      : (gameplay?.charges??charges)[type];
    const name=i<4 ? parts[i] : names[type];
    items.push({i,name,level,max,price});
  }
  return items;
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
