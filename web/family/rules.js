// Scalar fields keep their original layout. Custom drivers are a separate,
// bounded extension with their own validation and native pack entry.
import {validateFleet,validateTour,meetSummary,stats as carStats,validateVehicles,stockGear,dealerNames,gearNames,gearButtons,dealerPaints,
  defaultWeaponDamage,fullWeaponDamage,validateWeaponDamage,weaponIds} from '../motorsport.js';
import {validateDrivers,driverBytes,talentNames,builtInDrivers,maxDrivers} from '../characters.js';
import {extraCourses} from '../course-catalog.js';
import {SERIES,validateSeries,trackName,venueName,worlds} from '../track-data.js';
export const original=()=>({v:1,speed:100,circuit:0,settings:null,laps:[]});
export const opponentStyles=['Balanced','Cautious','Aggressive'];
export const opponentSkills=['Beginner','Skilled','Expert'];
// Zero keeps the original computer driver. Codes 1–9 group three skill
// levels under each driving style. Seat numbers never follow finishing order.
export function opponentSummary(opponents){
  if(!opponents)return [];
  return opponents.flatMap((code,i)=>code?[
    'P'+(i+1)+' · '+opponentStyles[Math.floor((code-1)/3)]+' · '+opponentSkills[(code-1)%3]
  ]:[]);
}
export const shortcutOptions=[[0,'Original'],...[6,5,4,3,2].map(n=>[n,'Jet-assisted · '+n+' checkpoints'])];
export const fields=[];
const add=(name,min,max,step=1)=>fields.push([name,min,max,step]);
const parts=['engine','tires','armor','suspension'];
const stats=['topSpeed','acceleration','tireGrip','cornering','jump'];
add('startingCash',1,250,1000);
for(let i=1;i<=4;i++) add('prize.'+i,0,99,1000);
for(let i=0;i<5;i++) add('car.'+i+'.price',1,250,1000);
for(const name of parts) for(let n=1;n<4;n++) add('price.'+name+'.'+n,1,250,1000);
for(const name of ['bearClaw','plasma','slipsauce','missile','beam','scatterpack','nitro','jets'])
  add('price.'+name,1,250,1000);
for(let i=0;i<5;i++) stats.forEach((s,j)=>add('car.'+i+'.'+s,[28,96,128,2,16][j],[48,208,232,8,64][j]));
for(let i=0;i<15;i++) ['topSpeed','acceleration','jump','cornering'].forEach((s,j)=>
  add('driver.'+i+'.'+s,0,[4,24,16,3][j]));
for(const key of ['solo','multi']) [8,10,12,14,14,14].forEach((n,i)=>add('points.'+key+'.'+i,1,4*n,100));
add('difficulty',0,3);
[...stats,'health'].forEach((name,i)=>{
  for(let n=0;n<4;n++) add('upgrade.'+name+'.'+n,Number(i===5),i===5||n?[6,20,14,3,12,12][i]:0);
});
const integer=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max;
export const validOpponents=codes=>Array.isArray(codes)&&codes.length===4&&
  Array.from(codes).every(n=>integer(n,0,9));
// Circuit 1–4 are relative to the planet. Extra circuits use their track ID.
// Lap overrides always use absolute track IDs, including all 36 stock tracks.
const extraTracks=new Map(extraCourses.map(({id,name})=>[id,name]));
export const circuits=new Map([[0,'Original order'],...[1,2,3,4].map(n=>[n,'Circuit '+n]),...extraTracks]);
export const validTrack=id=>integer(id,1,36)||extraTracks.has(id);
export function validateHiddenDrivers(hidden,customCount=0){
  const count=builtInDrivers.length+customCount;
  if(!integer(customCount,0,maxDrivers) || !Array.isArray(hidden) || hidden.length>count ||
     Array.from(hidden).some((id,i)=>!integer(id,0,count-1) || (i && id<=hidden[i-1])))
    throw Error('Check the list of hidden drivers.');
  if(hidden.length===count)throw Error('Keep at least one driver available for selection.');
  return hidden.slice();
}
export function selectableCount(rules){
  return builtInDrivers.length+(rules.drivers?.length??0)-(rules.hiddenDrivers?.length??0);
}
export function validateRules(r) {
  return normalizeRules(r);
}
// Before joining, guests receive the names but no portraits or voice samples.
// Validate custom IDs against those names without relaxing full rule validation.
export function validatePreview(r,names){
  if(!Array.isArray(names) || names.length>maxDrivers || Object.hasOwn(r??{},'drivers') ||
      names.some(name=>typeof name!=='string' || !name || name.length>15))
    throw Error('Invalid driver preview.');
  return normalizeRules(r,names.length);
}
function normalizeRules(r,previewCount=0) {
  const wheels=r && Object.hasOwn(r,'wheelSkills');
  const jets=r && Object.hasOwn(r,'jetSkips');
  const ai=r && Object.hasOwn(r,'opponents');
  const damage=r && Object.hasOwn(r,'weaponDamage');
  const hidden=r && Object.hasOwn(r,'hiddenDrivers');
  if(!r || r.v!==1 || (!circuits.has(r.circuit) && r.circuit!==SERIES) ||
    Object.hasOwn(r,'series')!==(r.circuit===SERIES) || ![75,100,110].includes(r.speed) ||
    (wheels && typeof r.wheelSkills!=='boolean') ||
    (jets && !integer(r.jetSkips,2,6)) ||
     !Array.isArray(r.laps) || r.laps.length>36+extraTracks.size || Object.keys(r).length!==5+Number(wheels)+Number(jets)+Number(ai)+Number(damage)+Number(hidden)+Number(Object.hasOwn(r,'drivers'))+Number(r.circuit===SERIES)+Number(Object.hasOwn(r,'fleet'))+Number(Object.hasOwn(r,'tour'))+Number(Object.hasOwn(r,'vehicles')))
    throw Error('Unsupported race settings.');
  if(ai && !validOpponents(r.opponents))
    throw Error('Check the four computer driver profiles.');
  if(r.circuit===SERIES && r.laps.length)throw Error('Use the lap count for each round of the championship.');
  const s=r.settings;
  if(s!==null){
    if(!Array.isArray(s) || s.length!==fields.length || s[0]<Math.min(s[7],s[8],s[9]))
      throw Error('Check starting cash and vehicle prices.');
    for(let i=0;i<fields.length;i++){
      const [key,min,max]=fields[i];
      if(!integer(s[i],min,max) || (i>=128 && i%4 && s[i]<s[i-1])) throw Error('Check '+key+'.');
    }
  }
  const laps=Array.from(r.laps,(row,i)=>{
    if(!Array.isArray(row)||row.length!==2||!validTrack(row[0])||!integer(row[1],1,9)||
       (i && row[0]<=r.laps[i-1][0])) throw Error('Invalid track lap counts.');
    return [...row];
  });
  const drivers=Object.hasOwn(r,'drivers')?validateDrivers(r.drivers):[];
  const hiddenDrivers=hidden?validateHiddenDrivers(r.hiddenDrivers,drivers.length||previewCount):[];
  const series=r.circuit===SERIES?validateSeries(r.series):null;
  const fleet=Object.hasOwn(r,'fleet')?validateFleet(r.fleet):null;
  const vehicles=Object.hasOwn(r,'vehicles')?validateVehicles(r.vehicles):null;
  const weaponDamage=damage?validateWeaponDamage(r.weaponDamage):null;
  const tour=Object.hasOwn(r,'tour')?validateTour(r.tour):null;
  const result={v:1,speed:r.speed,circuit:r.circuit,settings:s?.slice()??null,laps,
    ...(r.wheelSkills?{wheelSkills:true}:{}),...(jets?{jetSkips:r.jetSkips}:{}),...(drivers.length?{drivers}:{}),...(series?{series}:{}),...(fleet?{fleet}:{}),...(tour?{tour}:{}),
    ...(ai && r.opponents.some(Boolean)?{opponents:r.opponents.slice()}:{}),...(vehicles?{vehicles}:{}),
    ...(weaponDamage?.some((hp,i)=>hp!==defaultWeaponDamage[i])?{weaponDamage}:{}),
    ...(hiddenDrivers.length?{hiddenDrivers}:{})};
  // Preview excludes driver media. It must validate under the smaller
  // rules-only limit before a guest can claim the invitation.
  if((series||fleet||vehicles) && JSON.stringify({...result,drivers:undefined}).length>19800 ||
     drivers.length && JSON.stringify(result).length>189400)
    throw Error('The invitation is too large. Remove unused tracks or shorten driver audio.');
  return result;
}
export function fromPreset(preset){
  if(preset?.version!==1 || !preset.values || Object.keys(preset.values).length!==fields.length)
    throw Error('Select a gameplay preset exported by this editor.');
  return validateRules({...original(),...(Object.hasOwn(preset,'drivers')?{drivers:preset.drivers}:{}),
    ...(Object.hasOwn(preset,'hiddenDrivers')?{hiddenDrivers:preset.hiddenDrivers}:{}),settings:fields.map(([name,,,unit])=>{
    const value=preset.values[name];
    if(!Number.isInteger(value)) throw Error('Check '+name+'.');
    return value/unit;
  })});
}
export function describe(rules,previewNames,previewAbilities){
  const {settings:s,circuit,speed,laps,jetSkips,wheelSkills,drivers,series,fleet,tour,opponents,vehicles,weaponDamage,hiddenDrivers}=
    previewNames && !rules.drivers?validatePreview(rules,previewNames):validateRules(rules);
  const names=drivers?.map(d=>d.name)??previewNames;
  const edited=s || opponents || fleet || vehicles || weaponDamage || hiddenDrivers || tour || wheelSkills || jetSkips || speed!==100 || circuit || laps.length || names?.length;
  const lines=[edited?'Edited rules':'Original rules',speed+'% speed',series?.name??circuits.get(circuit)];
  if(hiddenDrivers){
    const roster=builtInDrivers.concat(names??[]);
    const available=roster.filter((_,i)=>!hiddenDrivers.includes(i));
    lines.push(available.length<=hiddenDrivers.length?'Selectable drivers · '+available.join(', '):
      'Hidden from selection · '+hiddenDrivers.map(i=>roster[i]).join(', '));
  }
  if(wheelSkills)lines.push('Wheeled car upgrades · advanced parts, power slides and Jet landings');
  if(jetSkips)lines.push('Jet-assisted shortcuts · skip up to '+jetSkips+' checkpoints');
  if(opponents)lines.push('Computer-controlled seats only',...opponentSummary(opponents));
  if(weaponDamage){
    const damage=fullWeaponDamage(weaponDamage),defaults=fullWeaponDamage();
    for(const id of weaponIds)if(damage[id]!==defaults[id])lines.push(gearNames[id]+' · '+damage[id]+' HP per hit');
  }
  lines.push(...meetSummary({tour,fleet}));
  if(vehicles){
    if(vehicles.every(v=>v.paints===0x3fd))lines.push('All nine dealer colors');
    else if(vehicles.some(v=>v.paints!==0x3d))lines.push('Custom dealer colors');
    vehicles.forEach((v,i)=>{
      const changes=v.equipment.some((id,j)=>id!==stockGear[i]?.[j])?v.equipment.map(id=>gearNames[id]):[];
      if(v.armor)changes.push('custom armor');
      if(v.capacity.some(n=>n!==7))changes.push('charge limits');
      if(changes.length)lines.push(dealerNames[i]+' · '+changes.join(', '));
    });
  }
  series?.rounds.forEach(({track,laps,world},i)=>lines.push(
    (i+1)+'. '+venueName(world,trackName(series,track))+' · '+worlds[world]+' · '+laps+(laps===1?' lap':' laps')));
  if(s) lines.push('$'+(s[0]*1000).toLocaleString('en-US')+' starting cash',
    'Prizes '+s.slice(1,5).map(n=>'$'+(n*1000).toLocaleString('en-US')).join(' / '),
    'Opponents · '+['Match game difficulty','Rookie','Veteran','Warrior'][s[127]]);
  if(names?.length)lines.push('Custom drivers · '+names.join(', '));
  names?.forEach((name,i)=>{
    const ability=drivers?.[i].ability??previewAbilities?.[i];
    if(ability)lines.push(name+' · '+talentNames[ability]);
  });
  if(!series)for(const [track,n] of laps) lines.push('Track '+track+' · '+n+(n===1?' lap':' laps'));
  return lines;
}
export function details(rules) {
  const lines=rules.settings?fields.map(([key,,,unit],i)=>key+'  '+(rules.settings[i]*unit)):[];
  if(rules.weaponDamage){
    const damage=fullWeaponDamage(rules.weaponDamage);
    lines.push('Weapon damage',...weaponIds.map(id=>gearNames[id]+' · '+damage[id]+' HP'));
  }
  rules.vehicles?.forEach((v,i)=>lines.push(dealerNames[i],
    ...v.equipment.map((n,j)=>gearButtons[j]+' · '+gearNames[n]+' · max '+v.capacity[j]),
    'Armor · '+(v.armor?.join(' / ')??'Global'),
    'Paint · '+dealerPaints.filter(([n])=>v.paints&(1<<n)).map(([,name])=>name).join(', ')));
  for(const c of rules.fleet?.cars??[])lines.push(c.name+' · base / max gain',
    ...carStats.map((s,i)=>s+'  '+c.stats[i]+' / +'+c.gains[i]));
  return lines.join('\n');
}
export function rulePack(rules) {
  const {laps,settings,drivers}=validateRules(rules);
  const entries=laps.map(([id,n])=>[4,id,[n]]);
  if(settings) entries.push([5,1,settings]);
  drivers?.forEach((d,i)=>entries.push([6,15+i,driverBytes(d)]));
  if(!entries.length)return null;
  const bytes=new Uint8Array(entries.reduce((n,[,,data])=>n+12+data.length,12)), view=new DataView(bytes.buffer);
  bytes.set(new TextEncoder().encode('RNRPACK1'));
  view.setUint32(8,entries.length,true);
  let offset=12;
  for(const [kind,id,data] of entries) {
    for(const n of [kind,id,data.length]){view.setUint32(offset,n,true); offset+=4;}
    bytes.set(data,offset);offset+=data.length;
  }
  return bytes;
}
export async function digest(data){
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),n=>n.toString(16).padStart(2,'0')).join('');
}
export const fingerprint=rules=>digest(new TextEncoder().encode(JSON.stringify(validateRules(rules))));

// Match the name and audio from each retired Family set together. Only the
// private team supplies replacements. Keep renamed or re-recorded drivers.
const oldNameClips=new Set([
  '4fc29de43ba43b3cab8f8e73685d74f9a350846e707929ce780d15fe91697ddb',
  '8e80ee110e79f0a5e248e7958a0d07f89580c23b1f7bbddbef607000b24c4074',
  '7271b68bda71d7fb33b08535c0d02312b65e95fe5e0e07718040f5ca6bc650e1',
  'fad267602f63d527e6243377c09f9c42e9b3b4e388ab5f196e378f375a76a0a6',
  'dbe159116ecd26f1cef496091894bc6be75a9800214a872621658a5b1b366008',
  '701eb021ef02b7b99f931ce9c72ca9b3c35a073bb848fb0c3c9a7e85ca2689cb',
  '7f3fe7728bc6e3e11a459f75e0943d12af5ba81a89bd8a79f56304566458573d',
  '98fbf85bd61ddb4e8fceb65310913d1ad0109d4363af0e80b583a493e87cc09a',
  'c0ae477fff6b403fdad0126b7cd11dbf8e4eec1a64c5ea27ff55a5d44b484154',
  '03fc8f14a559ff3f574fa694c2f3ef0c3397b7a7c42ece51150271256640d3ef',
  'ab8f689092690e89a24383127fe1acf953ef0a2210140ef3af55c254ac92840c',
  'dd2c61abddf840c34218b30fac671c5824007653adbd88f22eb96d85beb59530',
  '968ff9de82239495ad20d0aa0634bd75ed37f5d4caed97aa7a6856e0460824fc',
  '0029a53d79a8fe886ef031089cbae5fca3e4a5fa80be104a5d4999f33a67d510',
  '959be36785247008bca882cc93567938d2c13876e492b0106bac8583d836adad',
  'ba68953cf4b884432b15972ffb5cdc8b7af9ae102746d0bc2c6800d562ec71e3',
  '2809abd63db83b118f7674bb365adace97794a7a3d47c40230bdb7578e58e62e',
  '5d389d354ffb7aa62ce76c3d49127d54ea495f13f8483bccbae39f7afadeb5c1'
]);

// A renamed member can still be identified by a unique pair of portraits.
// Require a one-to-one match so an unrelated replacement cannot borrow
// another slot's name or a shared placeholder image.
function matchesPreviousTeam(drivers,team){
  const names=new Set(drivers.map(d=>d.name));
  const last=team[8];
  if(names.has(last.name) || (last.role && drivers.some(d=>d.role===last.role)))return false;
  const previous=team.slice(0,8);
  return previous.every(member=>{
    if(names.has(member.name))return true;
    const same=d=>d.portrait===member.portrait && d.hd===member.hd;
    if(!member.hd || team.filter(same).length!==1)return false;
    return drivers.some(d=>same(d) && !previous.some(other=>other.name===d.name));
  });
}

export async function refreshFamilyDrivers(rules,readTeam,{extendRoster=false,rosterVersion}={}) {
  if(!rules.drivers?.length)return rules;
  const previousRoster=extendRoster && rules.drivers.length===6;
  const fullRoster=rosterVersion===2 && rules.drivers.length===8;
  const keys=await Promise.all(rules.drivers.map(d=>digest(new TextEncoder().encode(d.name+'\n'+d.voice))));
  if(!previousRoster && !fullRoster && !keys.some(key=>oldNameClips.has(key)))return rules;
  const text=await readTeam();
  if(!text)return rules;
  const team=validateDrivers(JSON.parse(text).drivers);
  const drivers=rules.drivers.map((driver,i)=>{
    if(!oldNameClips.has(keys[i]))return driver;
    const voice=team.find(d=>d.name===driver.name)?.voice;
    return voice && voice!==driver.voice ? {...driver,voice} : driver;
  });
  // The first six may have been reordered or customized. Only append to
  // the complete earlier lineup, keeping every existing slot in place.
  if(previousRoster && team.length===7 &&
      team.slice(0,6).every(member=>drivers.some(d=>d.name===member.name))){
    drivers.push(team[6]);
  }
  // Only a shared v2 document can opt in. Explicit removals in v3, local
  // choices, invitations and career snapshots retain their chosen roster.
  if(fullRoster && team.length===9 && matchesPreviousTeam(drivers,team))drivers.push(team[8]);
  return drivers.some((d,i)=>d!==rules.drivers[i]) ? validateRules({...rules,drivers}) : rules;
}
