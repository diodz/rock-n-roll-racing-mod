// The invitation contains data only. Runtime art is generated locally from
// the same bounded body and paint choices on every device.
export const tourNames=['Career','Points Cup','Win Chase'];
export const stats=['Top speed','Acceleration','Tire grip','Cornering','Jump','Armor'];
export const limits=[[28,48,6],[96,208,20],[128,232,14],[2,8,3],[16,64,12],[1,12,11]];
export const slots=[[1,3,4],[0,2,5],[6,7]];
export const kits=['Bear Claw','VK Plasma','Slipsauce','Rogue','Sundog','Scatterpack','Nitro','Jump Jets'];
export const bodies=['Interceptor','Truck','Buggy'];
export const paints=['Glacier','Solar','Cherry','Jade','Violet','Pearl'];
export const designs=[
  {name:'Kestrel',body:0,color:0,stats:[40,174,181,4,28,4],gains:[5,16,11,2,8,5],equipment:[4,2,6]},
  {name:'Atlas',body:1,color:1,stats:[34,152,208,4,38,7],gains:[4,19,13,2,9,5],equipment:[3,5,6]},
  {name:'Firefly',body:2,color:3,stats:[36,185,190,6,46,4],gains:[4,12,12,1,12,5],equipment:[1,0,7]}
];
const shape=(o,keys)=>o && typeof o==='object' && Object.keys(o).length===keys.length && keys.every(k=>Object.hasOwn(o,k));
const valid=(v,lo,hi)=>Number.isInteger(v) && lo<=v && v<=hi;
const row=(a,defs,check)=>Array.isArray(a)&&a.length===defs.length&&defs.every((def,i)=>check(a[i],def,i));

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
       c.stats[5]+c.gains[5]>12||!row(c.equipment,slots,(n,options)=>options.includes(n)))
      throw Error('Check the handling, equipment and armor for '+c.name+'. Maximum armor is 12.');
    return {name:c.name,body:c.body,color:c.color,stats:[...c.stats],gains:[...c.gains],equipment:[...c.equipment]};
  });
  return {seats:[...fleet.seats],cars};
}
export function fleetBytes(input){
  const {cars,seats}=validateFleet(input);
  const bytes=[82,78,70,49,cars.length,...seats];
  for(const c of cars)bytes.push(...c.stats.slice(0,5),...c.gains.slice(0,5),...c.equipment,c.stats[5],c.gains[5]);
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
