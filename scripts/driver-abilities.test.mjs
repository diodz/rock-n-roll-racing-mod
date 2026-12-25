// Synthetic media only. The two creators and native pack loader must agree
// on the role, ability, and HD bits independently of roster position.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {driverBytes,validateDrivers,talentNames} from '../web/characters.js';
import {heroes,driverBonuses,setCharacters} from '../web/career.js';

const driver=(i,ability)=>({
  name:'TEST '+i,planet:'EARTH',role:i,bonus:[1,16,8,1],
  portrait:Buffer.alloc(2080,i).toString('base64'),
  voice:Buffer.from([1,...Array(8).fill(i)]).toString('base64'),
  ...(ability===undefined?{}:{ability}),
  ...(i%2?{}:{hd:Buffer.alloc(8192,i).toString('base64')})
});
const roster=Array.from({length:8},(_,i)=>driver(i+1,i<2?undefined:i%2+1));
roster.push(driver(0));

test('nine driver packs retain legacy bytes, role IDs, HD layers and new abilities',()=>{
  const drivers=validateDrivers(roster);
  assert.deepEqual(drivers,roster);
  const rows=drivers.map(driverBytes);
  assert.deepEqual(rows.map(row=>row[25]),[1,130,19,164,21,166,23,168,128]);
  const header=Buffer.alloc(12);
  header.write('RNRPACK1');
  header.writeUInt32LE(rows.length,8);
  const entries=rows.flatMap((row,i)=>{
    const entry=Buffer.alloc(12);
    entry.writeUInt32LE(6);
    entry.writeUInt32LE(15+i,4);
    entry.writeUInt32LE(row.length,8);
    return [entry,row];
  });
  const portraits=setCharacters(Buffer.concat([header,...entries]));
  try{
    assert.equal(heroes.length,24);
    for(const [i,d] of drivers.entries()){
      assert.equal(heroes[15+i],d.name);
      assert.equal(portraits[i].planet,d.planet);
      assert.deepEqual(Buffer.from(portraits[i].face),Buffer.from(d.portrait,'base64'));
      if(d.hd)assert.deepEqual(Buffer.from(portraits[i].hd),Buffer.from(d.hd,'base64'));
      else assert.equal(portraits[i].hd,null);
      const labels=driverBonuses(null,15+i);
      assert.equal(labels.length,4);
      if(d.ability)assert.equal(labels.at(-1),talentNames[d.ability]);
      else assert.deepEqual(labels,['Speed +1','Accel +1','Jump +1','Turn +1']);
    }
  }finally{setCharacters(null);}
});

test('reject malformed abilities, duplicate roles across abilities and a tenth driver',()=>{
  for(const bad of [0,3,-1,null,'1',false,1.5,8])assert.throws(()=>validateDrivers([driver(1,bad)]));
  assert.throws(()=>validateDrivers([driver(1,1),{...driver(1,2),name:'OTHER'}]));
  assert.throws(()=>validateDrivers([...roster,{...driver(0),name:'EXTRA'}]));
});

test('Python and browser encode identical driver bytes',t=>{
  const program=`
import sys, json
from scripts.assetlib.gameplay import encode_drivers
sys.stdout.buffer.write(b''.join(encode_drivers(json.load(sys.stdin))))
`;
  for(const binary of ['python','python3']){
    const r=spawnSync(binary,['-B','-c',program],{cwd:new URL('../',import.meta.url),windowsHide:true,
      input:JSON.stringify(roster),timeout:15000});
    if(r.error?.code==='ENOENT')continue;
    assert.equal(r.status,0,r.stderr.toString());
    assert.deepEqual(r.stdout,Buffer.concat(validateDrivers(roster).map(driverBytes)));
    return;
  }
  t.skip('Python unavailable');
});
