// Only fixed-size tile data and bounded name samples can cross the room
// boundary. Never import file names, arbitrary images, or URLs from peers.
const limits=[4,24,16,3];
export const maxDrivers=9;
// Stable IDs in menus, presets and careers. Custom drivers follow these slots.
export const builtInDrivers=['Snake Sanders','Cyberhawk','Ivanzypher','Katarina Lyons','Jake Badlands','Tarquinn','Olaf',
  'Viper Mackay','Grinder X19','Ragewortt','Roadkill Kelly','Butcher Icebone','J.B. Slash','Rip','Shred'];
export const talentNames=['None','Pit Crew','Reserve'];
// One point on Select Hero in the same order as the four driver bytes.
// Binary fractions preserve every existing preset value exactly.
export const bonusUnits={topSpeed:1,acceleration:16,jump:8,cornering:1};
export const fieldUnit=key=>key.startsWith('driver.')?bonusUnits[key.split('.')[2]]:1;
function label(s,width){
  return typeof s==='string' && s===s.trim() && s.length<=width &&
    /^[A-Z0-9 .'-]+$/.test(s) && /[A-Z0-9]/.test(s);
}
function binary(text,max){
  if(typeof text==='string' && text.length<=4*Math.ceil(max/3)){
    try{
      const bytes=atob(text);
      if(bytes.length<=max && btoa(bytes)===text)return bytes;
    }catch{/* reject non-base64 data */}
  }
  throw Error('Invalid driver media. Upload the portrait or voice again.');
}
// Validation only needs lengths and BRR flags. Materialize pixels and
// audio once when importing into the engine or uploading the portrait.
export function driverMedia(text,max){
  const raw=binary(text,max), bytes=new Uint8Array(raw.length);
  for(let i=0;i<bytes.length;i++)bytes[i]=raw.charCodeAt(i);
  return bytes;
}
export function validateDrivers(drivers){
  if(!Array.isArray(drivers)||drivers.length>maxDrivers)throw Error('Choose up to '+maxDrivers+' custom drivers.');
  const names=new Set(),roles=new Set();
  return Array.from(drivers,d=>{
    if(!d || typeof d!=='object' || Object.keys(d).length!==6+Number(Object.hasOwn(d,'hd'))+Number(Object.hasOwn(d,'ability')) ||
        !label(d.name,15) || !label(d.planet,10))
      throw Error('Enter a driver name and home planet using letters or numbers.');
    const {name,planet,role,bonus,portrait,voice}=d;
    if(names.has(name))throw Error('Give each custom driver a different name.');
    names.add(name);
    if(!Number.isInteger(role)||role<0||role>8||role && roles.has(role))
      throw Error('Assign each boss or rival role to only one driver.');
    roles.add(role);
    if(!Array.isArray(bonus)||bonus.length!==4 ||
        limits.some((hi,i)=>!Number.isInteger(bonus[i])||bonus[i]<0||bonus[i]>hi))
      throw Error('Invalid driver bonuses.');
    if(binary(portrait,2080).length!==2080)throw Error('Use a complete driver portrait.');
    const sample=binary(voice,4095);
    for(let i=0;i<sample.length;i+=9)
      if(sample.length%9 || (sample.charCodeAt(i)&3)!==Number(i+9===sample.length))throw Error('Invalid driver name clip.');
    const driver={name,planet,role,bonus:bonus.slice(),portrait,voice};
    if(Object.hasOwn(d,'ability')){
      if(!Number.isInteger(d.ability)||d.ability<1||d.ability>=talentNames.length)
        throw Error('Choose a valid driver ability.');
      driver.ability=d.ability;
    }
    if(Object.hasOwn(d,'hd')){
      if(binary(d.hd,8192).length!==8192)throw Error('Use a complete HD portrait.');
      driver.hd=d.hd;
    }
    return driver;
  });
}

// Kind 6 of RNRPACK1. Both editors produce the same bytes, including the
// fixed-width, space-padded fields expected by the original text renderer.
export function driverBytes(d){
  const voice=driverMedia(d.voice,4095),hd=d.hd?driverMedia(d.hd,8192):null;
  const data=new Uint8Array(2110+voice.length+(hd?.length||0));
  data.set(new TextEncoder().encode(d.name.padEnd(15)+d.planet.padEnd(10)));
  data.set([d.role|((d.ability??0)<<4)|(hd?128:0),...d.bonus],25);
  data.set(driverMedia(d.portrait,2080),30);
  data.set(voice,2110);
  if(hd)data.set(hd,2110+voice.length);
  return data;
}
