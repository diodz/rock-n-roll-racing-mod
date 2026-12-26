// Browser-only preferences for future races. Career snapshots, invitations
// and the imported game are managed separately and never enter this library.
import {fromPreset, original, validateRules} from './rules.js';
import {familyVehicles} from '../motorsport.js';
import {createEditorModel, exportPreset, presetName, valuesFor, toRules, familyRules, familySettings, familyJetSkips, useFamily} from './editor-model.js';

const appliedKey = 'family-applied-rules-v2';
const presetsKey = 'family-gameplay-presets-v1';
const maxPresets = 100;
export const maxPresetBytes=192*1024;
const folded = name => name.normalize('NFC').toUpperCase().toLowerCase();

function write(key,value) {
  try { localStorage.setItem(key,JSON.stringify(value)); }
  catch { throw Error('Could not save to this browser. Check storage access and available space.'); }
}

export function parseTeam(text) {
  if(text===null)return null;
  const team=parsePreset(text);
  if(!team.drivers?.length)throw Error('Missing family drivers.');
  return team;
}

export function familySnapshot(model, data) {
  if(!validRevision(data?.revision))throw Error('Invalid Family settings. Reopen Presets to retry.');
  const {revision,rules,team}=data;
  if(rules===null){
    const seed=parseTeam(team);
    return {revision,rules:familyRules(model,original(),0,seed),keepDrivers:!seed};
  }
  // Apply the new default only to a shared Family document from before
  // dealer tuning. Saved careers, named presets and explicit stock choices
  // never inherit a different vehicle setup.
  const shared=validateRules(rules);
  shared.vehicles??=familyVehicles();
  return {revision,rules:{...familySettings(model,shared),jetSkips:familyJetSkips}};
}

// The revision is a preference of this browser, never part of the rules
// that go into an invitation, save, room fingerprint or exported preset.
const validRevision=value=>typeof value==='string' && /^[\w-]{43}$/.test(value);
export function decodeChoice(raw) {
  const {familyRevision,rosterVersion,familyOriginalShortcuts,...rules}=JSON.parse(raw);
  if(familyRevision!==undefined && !validRevision(familyRevision))throw Error('Invalid Family revision.');
  if(rosterVersion!==undefined && rosterVersion!==2)throw Error('Invalid roster version.');
  // Old followers stored no field for the previous default. Remember an
  // explicit return to Original separately from the portable race rules.
  if(familyOriginalShortcuts!==undefined &&
     (familyOriginalShortcuts!==true || !familyRevision || Object.hasOwn(rules,'jetSkips')))
    throw Error('Invalid Family shortcut preference.');
  if(familyRevision && !familyOriginalShortcuts && !Object.hasOwn(rules,'jetSkips'))
    rules.jetSkips=familyJetSkips;
  const choice={rules:validateRules(rules),revision:familyRevision};
  if(!familyRevision && !rosterVersion && rules.drivers?.length===6)choice.extendRoster=true;
  return choice;
}
export function encodeChoice(rules,revision) {
  if(revision!==undefined && !validRevision(revision))throw Error('Invalid Family revision.');
  return {...validateRules(rules),...(revision?{familyRevision:revision}:{}),
    ...(revision && !rules.jetSkips?{familyOriginalShortcuts:true}:{}),
    ...(!revision && rules.drivers?.length===6?{rosterVersion:2}:{})};
}
export async function refreshChoice(gameBytes, choice, read) {
  if(!choice.revision)return choice;
  const data=await read();
  if(data.revision===choice.revision && choice.rules.vehicles)return choice;
  const model=createEditorModel(gameBytes);
  const snapshot=familySnapshot(model,data);
  const rules=useFamily(model,choice.rules,valuesFor(model,choice.rules).difficulty,snapshot,{keepShortcuts:true});
  return {rules,revision:snapshot.revision};
}

// Only an explicit editor action can add drivers. A shared preset is never
// part of the fallback for a new browser, older settings or damaged storage.
export function readApplied(gameBytes) {
  return readChoice(gameBytes).rules;
}
export function readChoice(gameBytes) {
  try {
    const raw=localStorage.getItem(appliedKey);
    return raw===null ? {rules:readLegacy(gameBytes)} : decodeChoice(raw);
  }catch{return {rules:original()};}
}

function readLegacy(gameBytes) {
  try {
    const previous=localStorage.getItem('family-applied-rules-v1');
    if(previous===null)return original();
    const rules=validateRules(JSON.parse(previous));
    // Old Family night silently forced Rookie. Correct only that exact
    // combination for future games. A new explicit choice always wins.
    if(gameBytes && rules.settings){
      const model=createEditorModel(gameBytes),family=model.presets.Family;
      const old=valuesFor(model,rules);
      if(old.difficulty===1 && Object.keys(family).every(k=>k==='difficulty'||old[k]===family[k]))
        return toRules(model,family,rules);
    }
    return rules;
  } catch { return original(); }
}

export function setApplied(rules,revision) {
  write(appliedKey,encodeChoice(rules,revision));
}

export function listPresets() {
  let raw;
  try { raw = localStorage.getItem(presetsKey); }
  catch { throw Error('Allow browser storage to use your saved presets.'); }
  if (raw === null) return [];
  try {
    const entries = JSON.parse(raw), seen = new Set();
    if (!Array.isArray(entries) || entries.length > maxPresets) throw Error();
    return entries.map(entry => {
      const name = presetName(entry.name,{stored:true}), id = folded(name);
      if (seen.has(id)) throw Error();
      seen.add(id);
      return {name,rules:validateRules(entry.rules)};
    });
  } catch {
    // Do not silently overwrite the user's library on a subsequent save.
    throw Error('Could not read saved presets. You can still export the current settings.');
  }
}

// "Family" was once available for personal presets. Keep its storage name
// intact for deletion and disambiguate it only in the editor.
export function savedLabel(name,entries) {
  if (folded(name)!=='family') return name;
  const used = new Set(entries.map(entry=>folded(entry.name)));
  let label = name+' (saved)';
  for (let i=2;used.has(folded(label));i++) label = name+' (saved '+i+')';
  return label;
}

export function savePreset(name,rules) {
  name = presetName(name);
  const entries = listPresets(), id = folded(name);
  if (entries.some(entry => folded(entry.name) === id)) throw Error('This preset name is already in use.');
  if (entries.length >= maxPresets) throw Error('Delete an old preset before creating another.');
  entries.push({name,rules:validateRules(rules)});
  write(presetsKey,entries);
  return entries;
}

export function deletePreset(name,rules) {
  const entries = listPresets(), i = entries.findIndex(entry => entry.name === name);
  if (i < 0 || JSON.stringify(entries[i].rules) !== JSON.stringify(validateRules(rules)))
    throw Error('Preset changed. Reopen the editor before deleting it.');
  entries.splice(i,1);
  write(presetsKey,entries);
  return entries;
}

export function parsePreset(text,baseRules=original()) {
  if(typeof text!=='string' || text.length>maxPresetBytes)
    throw Error('Choose a gameplay JSON file under 192 KB.');
  const size=new TextEncoder().encode(text).length;
  if(size>maxPresetBytes)throw Error('Choose a gameplay JSON file under 192 KB.');
  let file;
  try { file = JSON.parse(text.replace(/^\uFEFF/,'')); }
  catch { throw Error('Choose a valid gameplay JSON file under 64 KB or 192 KB with custom drivers.'); }
  if(size>65536 && !file?.drivers?.length)throw Error('Choose a gameplay JSON file under 64 KB.');
  const {settings,drivers,hiddenDrivers} = fromPreset(file);
  if (Object.keys(file).some(key => !['version','values','race','drivers','hiddenDrivers'].includes(key)))
    throw Error('Choose a preset exported by the gameplay editor.');
  const roster={...(drivers?{drivers}:{}),...(hiddenDrivers?{hiddenDrivers}:{})};
  if (!Object.hasOwn(file,'race')) {
    const {drivers,hiddenDrivers,...race}=baseRules;
    return validateRules({...race,settings,...roster});
  }
  const race = file.race;
  if (!race || typeof race !== 'object' || !['speed','circuit','laps'].every(k=>Object.hasOwn(race,k)) ||
      Object.keys(race).some(k=>!['speed','circuit','laps','jetSkips','wheelSkills','series','fleet','vehicles','weaponDamage','tour','opponents'].includes(k)))
    throw Error('Check the speed, circuit and track laps in this preset.');
  return validateRules({v:1,settings,...race,...roster});
}

export function serializePreset(model,rules) {
  // Use the same optional roster as the local editor. Always include race
  // defaults so an online import can explicitly clear old overrides.
  const {drivers,hiddenDrivers,settings,v,...race} = validateRules(rules);
  const preset = exportPreset(valuesFor(model,rules));
  // Dense cups can have hundreds of features. Keep the exported file
  // within the same size budget as its importer.
  const data={...preset,race,drivers,hiddenDrivers};
  return JSON.stringify(data,null,race.series?0:2);
}
