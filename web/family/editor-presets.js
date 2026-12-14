// Browser-only preferences for future races. Career snapshots, invitations
// and the imported game are managed separately and never enter this library.
import {fromPreset, original, validateRules} from './rules.js';
import {createEditorModel, exportPreset, presetName, valuesFor, toRules} from './editor-model.js';

const appliedKey = 'family-applied-rules-v2';
const presetsKey = 'family-gameplay-presets-v1';
const maxPresets = 100;
export const maxPresetBytes=160*1024;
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

export function withFamilyDrivers(rules,team) {
  return team?.drivers && !rules.drivers?.length ? validateRules({...rules,drivers:team.drivers}) : rules;
}

export function readApplied(gameBytes,team) {
  try {
    const raw=localStorage.getItem(appliedKey);
    if(raw!==null){
      const saved=JSON.parse(raw),rules=validateRules(saved);
      // An explicit empty roster means the host chose to play without the team.
      if(Object.hasOwn(saved,'drivers'))return rules;
      return withFamilyDrivers(rules,team);
    }
  }catch{return withFamilyDrivers(original(),team);}
  return withFamilyDrivers(readLegacy(gameBytes),team);
}

function readLegacy(gameBytes) {
  try {
    const previous=localStorage.getItem('family-applied-rules-v1');
    if(previous===null)return original();
    const rules=validateRules(JSON.parse(previous));
    // Old Family night silently forced Rookie. Correct only that exact
    // combination for future games. A new explicit choice always wins.
    if(gameBytes && rules.settings){
      const model=createEditorModel(gameBytes),family=model.presets['Family night'];
      const old=valuesFor(model,rules);
      if(old.difficulty===1 && Object.keys(family).every(k=>k==='difficulty'||old[k]===family[k]))
        return toRules(model,family,rules);
    }
    return rules;
  } catch { return original(); }
}

export function setApplied(rules,team) {
  const saved=validateRules(rules);
  if(team && !saved.drivers)saved.drivers=[];
  write(appliedKey,saved);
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
      const name = presetName(entry.name), id = folded(name);
      if (seen.has(id)) throw Error();
      seen.add(id);
      return {name,rules:validateRules(entry.rules)};
    });
  } catch {
    // Do not silently overwrite the user's library on a subsequent save.
    throw Error('Could not read saved presets. You can still export the current settings.');
  }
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
    throw Error('Choose a gameplay JSON file under 160 KB.');
  const size=new TextEncoder().encode(text).length;
  if(size>maxPresetBytes)throw Error('Choose a gameplay JSON file under 160 KB.');
  let file;
  try { file = JSON.parse(text.replace(/^\uFEFF/,'')); }
  catch { throw Error('Choose a valid gameplay JSON file under 64 KB or 160 KB with custom drivers.'); }
  if(size>65536 && !file?.drivers?.length)throw Error('Choose a gameplay JSON file under 64 KB.');
  const {settings} = fromPreset(file);
  if (Object.keys(file).some(key => !['version','values','race','drivers'].includes(key)))
    throw Error('Choose a preset exported by the gameplay editor.');
  const roster=Object.hasOwn(file,'drivers')?{drivers:file.drivers}:{};
  if (!Object.hasOwn(file,'race')) {
    const {speed,circuit,laps,series}=baseRules;
    return validateRules({v:1,settings,speed,circuit,laps,...(series?{series}:{}),...roster});
  }
  const race = file.race;
  if (!race || typeof race !== 'object' || Object.keys(race).length !== 3+Number(Object.hasOwn(race,'series')))
    throw Error('Check the speed, circuit and track laps in this preset.');
  return validateRules({v:1,settings,speed:race.speed,circuit:race.circuit,laps:race.laps,...(Object.hasOwn(race,'series')?{series:race.series}:{}),...roster});
}

export function serializePreset(model,rules) {
  // Use the same optional roster as the local editor. Always include race
  // defaults so an online import can explicitly clear old overrides.
  const {speed,circuit,laps,drivers,series} = validateRules(rules);
  const preset = exportPreset(valuesFor(model,rules));
  // Dense cups can have hundreds of features. Keep the exported file
  // within the same size budget as its importer.
  const data={...preset,race:{speed,circuit,laps,...(series?{series}:{})},drivers};
  return JSON.stringify(data,null,series?0:2);
}
