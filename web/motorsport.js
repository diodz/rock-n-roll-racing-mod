// The invitation contains data only. Runtime art is generated locally from
// the same bounded body and paint choices on every device.
export const tourNames=['Career','Points Cup','Win Chase'];
export const stats=['Top speed','Acceleration','Tire grip','Cornering','Jump','Armor'];
export const limits=[[28,48,6],[96,208,20],[128,232,14],[2,8,3],[16,64,12],[1,12,11]];
// Keep historical IDs and group forward, rear and movement items in the editor.
export const gearButtons=['X','B','Y'];
const classicSlots=[[1,3,4],[0,2,5],[6,7]];
export const minigun=8,dynamite=9,grapplingHook=10,inferno=11;
export const slots=gearButtons.map(()=>[...classicSlots[0],minigun,grapplingHook,inferno,...classicSlots[1],dynamite,...classicSlots[2]]);
export const flexibleKit=car=>!classicSlots.every((allowed,i)=>allowed.includes(car?.equipment?.[i]));
export const modelNames=['Battle Trak','Havac','Dirt Devil','Marauder','Air Blade'];
export const rallyModel=modelNames.length;
export const dealerNames=[...modelNames,'Pocket Rocket'];
// The gameplay price table keeps its original five cars and eight items.
export const baseModel=id=>id===rallyModel?3:id;
const chargePrices={[minigun]:1,[dynamite]:0,[grapplingHook]:3,[inferno]:4};
export const baseItem=id=>chargePrices[id]??id;
export const roundsPerCharge=6;
export const gearNames=['Bear Claw Mine','VK Plasma Rifle',"BF’s Slipsauce",'Rogue Missile','Sundog Beam',
  'K.OS Scatterpack','Lightning Nitro','Locust Jump Jets','Vulcan Minigun','Dynamite','Grappling Hook','Inferno Flamethrower'];
// Editor, presets and invitations use HP. Only the native boundary uses
// half-HP units. Preserve ten-entry presets unless Inferno is tuned.
export const weaponIds=Object.freeze([0,1,2,3,4,5,minigun,dynamite,inferno]);
export const defaultWeaponDamage=Object.freeze([2,2,0,3,1,1,0,0,0.5,4]);
export const fullWeaponDamage=(values=defaultWeaponDamage)=>
  values.length===10?[...values,0,0.5]:values.slice();
export function validateWeaponDamage(input){
  if(!Array.isArray(input) || (input.length!==10 && input.length!==12))
    throw Error('Check the weapon damage settings.');
  const damage=Array.from(input,(hp,id)=>{
    if(typeof hp!=='number' || !Number.isInteger(hp*2) || hp<0 || hp>12 ||
       (!weaponIds.includes(id) && hp!==0))
      throw Error('Check '+gearNames[id]+' damage. Use 0–12 HP in half-point steps for weapons only.');
    return hp;
  });
  return damage[inferno]===0.5?damage.slice(0,10):damage;
}
export const stockGear=[[3,5,6],[4,5,6],[1,2,7],[1,2,7],[3,0,6]];
// IDs follow the original indexed palettes. 1 belongs to the computer racers.
export const dealerPaints=[[2,'Black'],[0,'Blue'],[4,'Red'],[5,'Green'],[3,'Yellow'],
  [6,'Orange'],[7,'Silver'],[8,'Purple'],[9,'White']];
export function stockVehicles(){
  return stockGear.map(equipment=>({equipment:[...equipment],armor:null,capacity:[7,7,7],paints:0x3d}));
}
export function pocketRocket(){
  return {equipment:[minigun,6,7],armor:[5,6,8,10],capacity:[7,7,7],paints:0x3fd};
}
export function familyPocketRocket(){
  const car=pocketRocket();
  car.equipment[1]=dynamite;
  return car;
}
export function familyVehicles(){
  const cars=stockVehicles();
  for(const car of cars)car.paints=0x3fd;
  cars[2].equipment=[3,6,7];
  cars.push(familyPocketRocket());
  return cars;
}
export const kits=['Bear Claw','VK Plasma','Slipsauce','Rogue','Sundog','Scatterpack','Nitro','Jump Jets','Vulcan','Dynamite','Grapple','Inferno'];
export const bodies=['Interceptor','Truck','Buggy','Rally hatch'];
export const paints=['Glacier','Solar','Cherry','Jade','Violet','Pearl'];
export const designs=[
  {name:'Kestrel',body:0,color:0,stats:[40,174,181,4,28,4],gains:[5,16,11,2,8,5],equipment:[4,2,6]},
  {name:'Atlas',body:1,color:1,stats:[34,152,208,4,38,7],gains:[4,19,13,2,9,5],equipment:[3,5,6]},
  {name:'Firefly',body:2,color:3,stats:[36,185,190,6,46,4],gains:[4,12,12,1,12,5],equipment:[1,0,7]},
  {name:dealerNames[rallyModel],body:3,color:2,stats:[35,190,196,6,40,5],gains:[5,16,12,2,10,5],equipment:pocketRocket().equipment}
];
const shape=(o,keys)=>o && typeof o==='object' && Object.keys(o).length===keys.length && keys.every(k=>Object.hasOwn(o,k));
const valid=(v,lo,hi)=>Number.isInteger(v) && lo<=v && v<=hi;
const row=(a,defs,check)=>Array.isArray(a)&&a.length===defs.length&&defs.every((def,i)=>check(a[i],def,i));
const validEquipment=items=>row(items,slots,(n,options)=>options.includes(n))&&new Set(items).size===slots.length;

export function validateVehicles(input){
  if(!Array.isArray(input)||![modelNames.length,dealerNames.length].includes(input.length))
    throw Error('Check the five dealer vehicles and optional Pocket Rocket.');
  return Array.from(input,(car,i)=>{
    if(!shape(car,['equipment','armor','capacity','paints'])||
       !validEquipment(car.equipment)||
       !row(car.capacity,slots,n=>valid(n,1,7)))
      throw Error('Choose three different items and set charge limits of 1–7 for '+dealerNames[i]+'.');
    if(car.armor!==null && !row(car.armor,[0,1,2,3],(n,_,j)=>valid(n,j?car.armor[j-1]:1,12)))
      throw Error('Use 1–12 HP and keep armor levels in ascending order for '+dealerNames[i]+'.');
    if(!valid(car.paints,0,0x3fd)||(car.paints&2)||dealerPaints.filter(([id])=>car.paints&(1<<id)).length<5)
      throw Error('Choose at least five paint colors for '+dealerNames[i]+'.');
    return {equipment:[...car.equipment],armor:car.armor?.slice()??null,capacity:[...car.capacity],paints:car.paints};
  });
}

export function validateFleet(fleet){
  if(!shape(fleet,['cars','seats'])||!Array.isArray(fleet.cars)||!valid(fleet.cars.length,1,8)||
     !row(fleet.seats,[0,1,2,3],id=>valid(id,0,fleet.cars.length)))
    throw Error('Choose up to eight designs and a valid car for each seat.');
  const used=new Set();
  const cars=Array.from(fleet.cars,c=>{
    if(!shape(c,['name','body','color','stats','gains','equipment'])||typeof c.name!=='string'||
       !/^[a-z0-9][a-z0-9 .'-]{0,19}$/i.test(c.name)||c.name!==c.name.trim()||used.has(c.name.toUpperCase()))
      throw Error('Give each design a unique name of 1–20 letters or numbers.');
    used.add(c.name.toUpperCase());
    if(!valid(c.body,0,bodies.length-1)||!valid(c.color,0,paints.length-1)||
       !row(c.stats,limits,(n,[lo,hi])=>valid(n,lo,hi))||!row(c.gains,limits,(n,[,,hi])=>valid(n,0,hi))||
       c.stats[5]+c.gains[5]>12||!validEquipment(c.equipment))
      throw Error('Check the handling and armor for '+c.name+' and choose three different items. Maximum armor is 12.');
    return {name:c.name,body:c.body,color:c.color,stats:[...c.stats],gains:[...c.gains],equipment:[...c.equipment]};
  });
  return {seats:[...fleet.seats],cars};
}
export function fleetBytes(input,vehicles){
  const {cars,seats}=!input&&vehicles?{cars:[],seats:[0,0,0,0]}:validateFleet(input);
  // Flexible Fleet designs first appeared after RNF2. Use its seat-aware
  // promotion rules even if all dealer cars are stock. Historical RNF1
  // sessions keep their original bytes and grid-index assignments.
  if(!vehicles && cars.some(flexibleKit))vehicles=stockVehicles();
  // Only the sixth dealer row needs RNF3. Keep RNF1 and RNF2 replay bytes exact.
  const format=vehicles ? vehicles.length===dealerNames.length ? 51 : 50 : 49;
  const bytes=[82,78,70,format,cars.length,...seats];
  for(const c of cars)bytes.push(...c.stats.slice(0,5),...c.gains.slice(0,5),...c.equipment,c.stats[5],c.gains[5]);
  if(vehicles)for(const c of validateVehicles(vehicles))
    bytes.push(...c.equipment,...(c.armor??[0,0,0,0]),...c.capacity,c.paints&255,c.paints>>8);
  return Uint8Array.from(bytes);
}
export function validateTour(t){
  if(!shape(t,['mode','target'])||!valid(t.mode,1,2)||!valid(t.target,1,12))
    throw Error('Choose Points Cup or Win Chase and a target from 1 to 12.');
  return {mode:t.mode,target:t.target};
}
export function tourTitle({mode,target}){
  const unit=mode===1?'race':'win';
  return tourNames[mode]+' · '+target+' '+unit+(target===1?'':'s');
}
export const assigned=(fleet,i)=>fleet?.cars[fleet.seats[i]-1];
export function meetSummary({fleet,tour}){
  const lines=tour?[tourTitle(tour),'Podium streak · $5,000 for each consecutive podium after the first']: [];
  fleet?.seats.forEach((id,i)=>{
    if(!id)return;
    const car=fleet.cars[id-1];
    lines.push('P'+(i+1)+' · '+car.name+' · '+car.equipment.map(id=>kits[id]).join(' / '));
  });
  return lines;
}
