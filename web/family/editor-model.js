// Mirror scripts/assetlib/gameplay.py using logical game data offsets.
import {LIBRARY_SIZE,libraryView} from '../library.js';
import {fields, fromPreset, original, validateRules} from './rules.js';
import {familyVehicles,stockVehicles} from '../motorsport.js';

const stats = ['topSpeed','acceleration','tireGrip','cornering','jump'];
const bonuses = ['topSpeed','acceleration','jump','cornering'];
const driverRows = [0,1,2,3,4,5,6,0,1,2,3,4,5,1,4];
const prices = {engine:0x9b96,tires:0x9bae,armor:0x9ba2,suspension:0x9bba};
const equipment = ['bearClaw','plasma','slipsauce','missile','beam','scatterpack','nitro','jets'];
const effects = [0x96711,0x96715,0x96719,0x9671d,0x96721,0x213a];
const incompatible = () => Error('Import a compatible game copy to edit gameplay settings.');

export function createEditorModel(gameBytes) {
  // Legacy preset migration can request just the model without opening the UI.
  if (gameBytes?.length === LIBRARY_SIZE) gameBytes = libraryView(gameBytes);
  if (!(gameBytes instanceof Uint8Array) || gameBytes.length !== 1048576) throw incompatible();
  const planets = ['Chem VI','Drakonis','Bogmire','New Mojave','NHO','Inferno'];
  const availability = Array.from({length:5}, () => []);
  const values = {startingCash:20000, difficulty:0, 'prize.4':0};

  // Both tables use packed decimal. Prices are little-endian, while
  // prize payouts have their most significant 16-bit word first.
  function money(offset, order = [3,2,1,0]) {
    let amount = 0;
    for (const i of order) {
      const byte = gameBytes[offset + i], high = byte >> 4, low = byte & 15;
      if (high > 9 || low > 9) throw incompatible();
      amount = amount * 100 + high * 10 + low;
    }
    return amount;
  }
  for (let i=0; i<3; i++) values['prize.'+(i+1)] = money(0xfeb8 + 28*i, [1,0,3,2]);
  planets.forEach((planet,i) => {
    for (let slot=0; slot<3; slot++) {
      const car = gameBytes[0x929c + i + 6*slot];
      const price = money(0x92ae + 4*i + gameBytes[0x9294+slot]);
      const key = 'car.'+car+'.price';
      if (!availability[car] || (key in values && values[key] !== price)) throw incompatible();
      if (!availability[car].includes(planet)) availability[car].push(planet);
      values[key] = price;
    }
    values['points.solo.'+i] = 100*gameBytes[0xaf0c+i];
    values['points.multi.'+i] = 100*gameBytes[0xaf12+i];
  });
  for (const [part,offset] of Object.entries(prices)) {
    for (let level=1; level<=3; level++) values['price.'+part+'.'+level] = money(offset + 4*(level-1));
  }
  equipment.forEach((item,i) => {
    const slot = gameBytes[0xaf18+i] + (i>=6 ? 6 : 0);
    values['price.'+item] = money(0x9bc6 + 4*slot);
  });
  stats.forEach((stat,i) => {
    for (let car=0; car<5; car++) values['car.'+car+'.'+stat] = gameBytes[0x966f8+5*i+car];
  });
  driverRows.forEach((row,i) => {
    bonuses.forEach((stat,j) => { values['driver.'+i+'.'+stat] = gameBytes[0xabed+7*j+row]; });
  });
  [...stats,'health'].forEach((stat,i) => {
    for (let n=0; n<=3; n++) values['upgrade.'+stat+'.'+n] = gameBytes[effects[i]+n];
  });

  const base = exportPreset(values).values;
  const family = {...base, startingCash:50000, 'prize.1':15000, 'prize.2':10000,
    'prize.3':7000, 'prize.4':4000};
  const bounds = Object.fromEntries(fields.map(([key,lo,hi,unit]) => [key,[lo*unit,hi*unit,unit]]));
  return {original:base, presets:{Original:base,Family:family}, bounds, planets, availability};
}

function humanValues(settings) {
  return Object.fromEntries(fields.map(([key,,,unit],i) => [key,settings[i]*unit]));
}

export function valuesFor(model, rules) {
  const {settings} = validateRules(rules);
  return settings ? humanValues(settings) : {...model.original};
}

export function toRules(model, values, baseRules=original()) {
  const {settings} = fromPreset({version:1, values});
  const unchanged = fields.every(([key]) => values[key] === model.original[key]);
  return validateRules({...baseRules, settings:unchanged ? null : settings});
}

// Named presets never override the host's current computer driver choice.
// Treat older saved presets the same way without rewriting their contents.
export function presetRules(model, rules, difficulty, opponents) {
  const {opponents:stored,...race}=rules;
  return toRules(model,{...valuesFor(model,rules),difficulty},
    opponents ? {...race,opponents} : race);
}

// Custom driver IDs are positions in this exact roster. Always replace the
// visibility list together with the drivers, including when either is empty.
function roster({drivers,hiddenDrivers}) {
  return {...(drivers?{drivers}:{}),...(hiddenDrivers?{hiddenDrivers}:{})};
}

// Shortcuts are a host race option. Selecting Family sets the default,
// while refreshing shared tuning keeps the host's subsequent choice.
export const familyJetSkips=6;

// Before the first shared save, the private seed supplies only the roster.
export function familyRules(model, race, difficulty, team) {
  const {drivers,hiddenDrivers,weaponDamage,...options}=race;
  return toRules(model,{...model.presets.Family,difficulty},
    {...options,jetSkips:familyJetSkips,wheelSkills:true,vehicles:familyVehicles(),...roster(team??race)});
}

// A shared preset carries the roster and tuning only. Derive it from a
// validated draft so local races, custom tracks and AI overrides stay local.
export function familySettings(model, rules) {
  const {vehicles,weaponDamage}=rules;
  return toRules(model,{...valuesFor(model,rules),difficulty:0},
    {...original(),wheelSkills:!!rules.wheelSkills,vehicles:vehicles??stockVehicles(),...(weaponDamage?{weaponDamage}:{}),...roster(rules)});
}

export function useFamily(model, race, difficulty, snapshot, {keepShortcuts=false}={}) {
  const {drivers,hiddenDrivers,weaponDamage:previousDamage,...options}=race;
  if(!keepShortcuts)options.jetSkips=familyJetSkips;
  const {weaponDamage}=snapshot.rules;
  return toRules(model,{...valuesFor(model,snapshot.rules),difficulty},
    {...options,wheelSkills:!!snapshot.rules.wheelSkills,vehicles:snapshot.rules.vehicles,...(weaponDamage?{weaponDamage}:{}),
      ...roster(snapshot.keepDrivers?race:snapshot.rules)});
}

// Desktop v1 files only carry tuning values. Keep track-specific overrides,
// room details and local preset names out of exported JSON.
export function exportPreset(values) {
  const {settings} = fromPreset({version:1, values});
  return {version:1, values:humanValues(settings)};
}

export function presetName(name,{stored=false}={}) {
  if (typeof name !== 'string' || [...name.trim()].length > 40 ||
      !/[\p{L}\p{N}]/u.test(name) || /[\p{C}\p{Z}]/u.test(name.replaceAll(' ','')))
    throw Error('Use 1–40 printable characters and include a letter or number.');
  const clean = name.trim();
  const lower = clean.toLowerCase();
  if (['original','family night'].includes(lower) || (!stored && lower==='family') || Object.hasOwn(Object.prototype,clean))
    throw Error('This preset name is reserved. Choose another name.');
  return clean;
}
