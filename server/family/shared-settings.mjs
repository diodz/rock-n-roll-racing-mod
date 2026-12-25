import {validateRules,fields,refreshFamilyDrivers} from '../../web/family/rules.js';
import {familyPocketRocket,rallyModel,dynamite} from '../../web/motorsport.js';
import {validTeam} from './assets.mjs';
import {digest,secret} from './credentials.mjs';

// Separate from the read-only seed roster, private game and device registry.
export const sharedKey='presets/family-shared-v1.json';
export const maxSharedBytes=192*1024;
export class SharedError extends Error {
  constructor(status,message) {super(message);this.status=status;}
}

const difficulty=fields.findIndex(([key])=>key==='difficulty');
const revisionOK=value=>typeof value==='string' && /^[\w-]{43}$/.test(value);
const invalid=()=>new SharedError(422,'Invalid saved Family settings.');
const keys=new Set(['v','speed','circuit','laps','settings','drivers','hiddenDrivers','vehicles','weaponDamage','wheelSkills']);

// Share only the gameplay balance and driver roster. Each host still selects
// their own race, fleet, custom tracks and computer difficulty.
function sharedRules(rules) {
  try {
    if (!rules || Object.keys(rules).some(k=>!keys.has(k))) throw Error();
    const clean=validateRules(rules);
    if (clean.speed!==100 || clean.circuit!==0 || clean.laps.length ||
        (clean.settings && clean.settings[difficulty]!==0)) throw Error();
    return clean;
  } catch {
    throw new SharedError(400,'Invalid Family settings.');
  }
}

async function decodeDocument(text) {
  try {
    if (typeof text!=='string' || new TextEncoder().encode(text).length>maxSharedBytes) throw Error();
    const saved=JSON.parse(text);
    if (!revisionOK(saved?.revision)) throw Error();
    const legacy=!Object.hasOwn(saved,'equipmentVersion');
    const hasWheels=Object.hasOwn(saved,'wheelSkillsVersion');
    if(hasWheels && saved.wheelSkillsVersion!==1)throw Error();
    const extendRoster=!Object.hasOwn(saved,'rosterVersion');
    // Pre-versioned documents have neither marker. The roster marker
    // arrived midway through v2, before the sixth dealer slot in v3.
    if(!legacy && ![2,3,4].includes(saved.equipmentVersion))throw Error();
    if(extendRoster ? saved.equipmentVersion>=3 : legacy || ![2,3].includes(saved.rosterVersion))throw Error();
    if(saved.rosterVersion===3 && saved.equipmentVersion!==4)throw Error();
    if(Object.keys(saved).length!==(legacy?2:extendRoster?3:4)+Number(hasWheels))throw Error();
    const rules=sharedRules(saved.rules);
    let revision=saved.revision;
    // Follow the new Family default once. Subsequent explicit opt-outs
    // are represented by the version marker and an absent rule.
    if(!hasWheels){
      rules.wheelSkills=true;
      revision=await digest('wheel-skills-v1\n'+revision);
    }
    // Only the previous shared Family kit inherits the new default. Give
    // followers a new revision without writing on read. Explicit oil choices
    // saved from this editor survive refresh, even with the same three IDs.
    const devil=rules.vehicles?.[2];
    if (legacy && (!devil || devil.equipment.join(',')==='3,2,7')) {
      if (devil) devil.equipment[1]=6;
      revision=await digest('equipment-v2\n'+revision);
    }
    // Only pre-v3 lineups gain a sixth car. Respect later removals and
    // custom kits, including a return to Nitro saved after the v4 change.
    const hatch=rules.vehicles?.[rallyModel];
    if((legacy || saved.equipmentVersion===2) && rules.vehicles && !hatch){
      rules.vehicles.push(familyPocketRocket());
      revision=await digest('equipment-v4\n'+revision);
    }else if(saved.equipmentVersion!==4 && (!rules.vehicles || hatch?.equipment.join(',')==='8,6,7')){
      // Without dealer rows the browser supplies the Family defaults.
      // Refresh its cached revision even when there is no row to edit.
      if(hatch)hatch.equipment[1]=dynamite;
      revision=await digest('equipment-v4\n'+revision);
    }
    return {revision,rules,extendRoster,rosterVersion:saved.rosterVersion};
  } catch {
    throw invalid();
  }
}

export async function readShared({readDocument,readTeam}) {
  try {
    const text=await readDocument();
    if (text!=null) {
      const saved=await decodeDocument(text);
      const rules=await refreshFamilyDrivers(saved.rules,async()=>{
        const bytes=await readTeam();
        return bytes && new TextDecoder().decode(bytes);
      },saved);
      if (rules===saved.rules) return {revision:saved.revision,rules,team:null};
      // Refresh followers and reject stale editors without mutating the stored preset on read.
      const revision=await digest(saved.revision+'\n'+JSON.stringify(rules.drivers));
      return {rules,revision,team:null};
    }
    // Only a missing document adopts the complete seed roster.
    // Its exact content binds the first edit even across server restarts.
    const bytes=await readTeam();
    if (bytes!=null && !validTeam(bytes)) throw invalid();
    const team=bytes==null ? null : new TextDecoder('utf-8',{ignoreBOM:true}).decode(bytes);
    const revision=await digest('wheel-skills-v1\nequipment-v4\n'+(team===null ? 'empty' : 'team\n'+team));
    return {revision,rules:null,team};
  } catch (e) {
    if (e instanceof SharedError) throw e;
    throw new SharedError(503,'Family settings unavailable. Try again.');
  }
}

// The caller serializes compare + write across all writers to this store.
// Check access again after every read that could have outlived the session.
export async function saveShared(store,request,check=()=>{}) {
  check();
  if (!revisionOK(request?.revision)) throw new SharedError(400,'Invalid Family revision.');
  if (Object.keys(request).length!==2) throw new SharedError(400,'Invalid Family settings.');
  const rules=sharedRules(request.rules);
  const current=await readShared(store);
  check();
  if (request.revision!==current.revision)
    throw new SharedError(409,'Family settings changed. Reload Family before saving again.');
  const revision=secret();
  // A subsequent save explicitly chooses its roster, including removals.
  const text=JSON.stringify({revision,rules,equipmentVersion:4,rosterVersion:3,wheelSkillsVersion:1});
  if (new TextEncoder().encode(text).length>maxSharedBytes)
    throw new SharedError(400,'Invalid Family settings.');
  try {
    await store.writeDocument(text);
  } catch (e) {
    if (e instanceof SharedError) throw e;
    throw new SharedError(503,'Could not save Family settings. Try again.');
  }
  return {revision,rules,team:null};
}
