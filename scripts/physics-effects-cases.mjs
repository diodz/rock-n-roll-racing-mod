import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';
import {createRaceViews} from '../web/race-views.js';
import {gridInput} from '../web/family/benchmark.js';
import {createEditorModel,toRules} from '../web/family/editor-model.js';
import {rulePack} from '../web/family/rules.js';
import {designs,fleetBytes} from '../web/motorsport.js';

const idle=[0,0,0,0];
const oil=0x23f6,hazard=0x23f8,cash=0x23fa,charge=0x23fc,repair=0x23fe;

// Other grid spots can share a tile strip, making a second collection
// indistinguishable from a bad owner. Move the target onto the first spot.
function firstSpot(r,car){
  for(const off of [0xdc,0xee]){
    const start=r.readIntLE(off,3);
    r.writeIntLE(r.readIntLE(off+3*car,3),off,3);
    r.writeIntLE(start,off+3*car,3);
  }
  if(car&1)r.writeInt16LE(52,0xdd+car*3); // right half
}
function firstTile(r){
  assert.deepEqual([r.readInt16LE(0xdd),r.readInt16LE(0xef)],[48,176]);
  const group=r.readUInt16LE(0x10000+192*66+2*(72>>2));
  return 0x189c0+r.readUInt16LE(0x15dc0+group);
}
function insert(r,tile,kind){
  r.writeUInt16LE(kind,tile);
  r.writeUInt16LE(kind+1,tile+2);
}

export function compareFrame(stock,probe,car){
  function draw(e){
    const hash=e.m._rnr_state_hash();
    const rendered=createRaceViews(e.m).render(1<<car,{wide:true,hd:true,light:5},[]);
    assert.equal(e.m._rnr_state_hash(),hash,'Rendering changed race state');
    assert.ok(rendered.cameras[0].byteLength && rendered.views[0].tiles.length);
    assert.equal(rendered.views[0].hud.player,car);
    return rendered;
  }
  assert.ok(isDeepStrictEqual(draw(stock),draw(probe)),'Camera, HD map, sprites, lights or HUD differ');
}

// Synthetic fixtures only touch the initial RAM of each fork. All subsequent
// ticks, including tile removal, notifications and recovery, run normally.
export function effectCases(stock,probe,step,drive,headOn){
  const r=stock.ram,anchors={};
  const tick=(draw=false,seats=4)=>step(seats,idle,!draw);
  function fixture(change,anchor=drive){
    stock.restore(anchor);
    change(r);
    const before=Buffer.from(stock.save());
    probe.restore(before);
    return before;
  }
  const event=(e,i)=>e.m._rnr_event(6+i);
  function notice(owner,kind){
    for(const e of [stock,probe])
      for(let i=0;i<4;i++)assert.equal(event(e,i),i===owner?kind:0,'P'+(i+1)+' notification');
  }
  const frame=car=>compareFrame(stock,probe,car);

  stock.restore(drive);
  const tile=firstTile(r),place=kind=>insert(r,tile,kind);
  function remaining(kind){
    assert.deepEqual([r.readUInt16LE(tile),r.readUInt16LE(tile+2)],[kind,kind?kind+1:0]);
  }
  for(let car=0;car<4;car++){
    const snapshot=fixture(()=>{
      firstSpot(r,car);
      place(cash);
    });
    if(car===3)anchors.cash=snapshot;
    const neighbors=()=>[r.readUInt16LE(tile-2),r.readUInt16LE(tile+4)],before=neighbors();
    tick(true);
    remaining(0);
    assert.deepEqual(neighbors(),before,'Neighbor tile removed');
    notice(car,0x3fa);
    frame(car);
    const balances=()=>[r.readUInt32LE(0xe06),r.readUInt32LE(0xe0a),
      stock.m._rnr_event(2),stock.m._rnr_event(3)];
    const expected=[0x2000,0x2000,0,0];
    expected[car]+=car<2?0x1000:1000;
    assert.deepEqual(balances(),expected);
    for(let t=2;t<=59;t++)tick();
    notice(car,0x3fa);
    tick(true);
    notice(car,0);
    frame(car);
    assert.deepEqual(balances(),expected,'Duplicate payment');
    if(car>=2){
      stock.restore(snapshot);
      probe.restore(snapshot);
      tick(false,2);
      notice(car,0);
      assert.deepEqual(balances(),[0x2000,0x2000,0,0],'Bot paid a human');
    }
  }
  for(const [field,value] of [[0xc82,1],[0xedf,0],[0xef1,0],[0xc29,16],[0xc29,17]]){
    fixture(()=>{
      place(cash);
      r[field]=value;
      if(field===0xc29){r[0xc7e]=1;r[0xa45]=value;}
    });
    tick();
    remaining(value===16?0:cash);
    notice(0,value===16?0x3fa:0);
  }
  fixture(()=>{r.writeUInt32LE(0x99000,0xe06);place(cash);});
  tick();
  assert.equal(r.readUInt32LE(0xe06),0x100000,'Decimal carry');
  tick();
  tick();
  const slots=[0xe95,0xe99,0xead];
  anchors.restock=fixture(()=>{
    place(charge);
    slots.forEach((off,i)=>{r[off]=[0,6,7][i];});
  },Buffer.from(stock.save()));
  notice(0,0x3fa);
  tick(true);
  assert.deepEqual(slots.map(off=>r[off]),[1,7,7]);
  remaining(0);
  notice(0,0x3fc);
  frame(0);
  for(let armor=0;armor<4;armor++){
    const before=fixture(()=>{place(repair);r[0xedf]=2;r[0xdfe]=armor;});
    if(!armor)anchors.repair=before;
    tick();
    remaining(0);
    notice(0,0x3fe);
    assert.equal(r[0xedf],6+armor*2);
  }
  for(const moving of [false,true]){
    const before=fixture(()=>{
      place(oil);
      if(moving){r[0x48]=r[0x80]=24;r[0x84]=8;r[0xc7a]=1;}
    });
    if(moving)anchors.oil=before;
    tick();
    remaining(oil);
    notice(0,0);
    assert.deepEqual([r[0xc7a],r[0xcbd]],moving?[0,10]:[12,0]);
  }
  for(const hp of [1,2,3,6]){
    const before=fixture(()=>{place(hazard);r[0xedf]=hp;});
    if(hp===1)anchors.hazard=before;
    tick();
    remaining(0);
    notice(0,0);
    assert.deepEqual([r[0xedf],r[0xc76],r[0xcc1]],[Math.max(0,hp-2),10,0]);
    tick();
    assert.equal(r[0xcc1],hp<=2?10:0,'Hazard wreck timing');
  }

  // The course surface deals damage at intervals. A fatal hit sets the
  // forced-wreck flag for the next car pass.
  anchors.surface=fixture(()=>{
    const cell=0x1b00+58*16;
    r[cell]=4;
    r[cell+14]=2;
    r[cell+15]=7;
    r[0xedf]=2;
  });
  const surface=new Map([[1,[3,1,0,0]],[4,[2,1,0,0]],[7,[1,1,0,0]],[10,[3,0,1,0]],[11,[3,0,0,10]]]);
  for(let t=1;t<=11;t++){
    tick();
    if(surface.has(t))assert.deepEqual([r[0xe4f],r[0xedf],r[0xcc5],r[0xcc1]],surface.get(t));
  }

  // A normal button press starts an object on a collision course with P2.
  // P1 and P3 use separate stores for the knockout bonus.
  for(const owner of [0,2])for(const hp of [1,2,6]){
    fixture(()=>{
      r.writeInt16LE(r.readInt16LE(0xdd+3*owner)-24,0xe0);
      r.writeInt16LE(r.readInt16LE(0xef+3*owner)-12,0xf2);
      r.writeUInt32LE(0x99000,0xe06);
      r[0xee0]=hp;
    });
    const pads=idle.slice();
    pads[owner]=0x4000;
    step(4,pads,true);
    for(let t=2;t<6;t++)tick();
    if(hp===1)anchors['impactP'+(owner+1)]=Buffer.from(stock.save());
    tick();
    assert.deepEqual([r[0xee0],r[0xc77],r[0xc7b],r[0xcc6],r[0xcc2]],
      hp===6?[4,10,14,0,0]:[0,0,12,1,0]);
    assert.equal(r.readUInt32LE(0xe06),!owner&&hp<=2?0x100000:0x99000);
    assert.equal(stock.m._rnr_event(2),owner&&hp<=2?1000:0);
    tick();
    tick();
    assert.equal(r[0xcc2],hp<=2?10:0);
  }

  fixture(()=>{r[0xedf]=0;r.writeUInt16LE(19,0xf0f);});
  tick();
  tick();
  assert.deepEqual([r[0xcc1],r.readUInt16LE(0xf0f)],[10,19],'Full debris pool');
  fixture(()=>{r[0xed3]=3;r[0xef1]=0;});
  for(let t=0;t<12;t++)tick();
  assert.equal(r[0xed3],3,'Recovery advanced for a finished car');

  anchors.wreck=fixture(()=>{r[0xedf]=1;},headOn);
  const milestones=new Map([[1,[0,10,0]],[28,[0,1,0]],[31,[0,0,39]],[145,[0,0,1]],[148,[6,0,0]]]);
  for(let t=1;t<=148;t++){
    if(t===31)anchors.explosion=Buffer.from(stock.save());
    if(t===148)anchors.respawn=Buffer.from(stock.save());
    tick(milestones.has(t));
    if(milestones.has(t)){
      assert.deepEqual([r[0xedf],r[0xcc1],r[0xed3]],milestones.get(t),'Recovery tick '+t);
      frame(0);
    }
  }
  assert.equal(r[0xc7a],12,'Respawn heading');
  for(let armor=0;armor<4;armor++){
    fixture(()=>{r[0xdfe]=armor;},anchors.respawn);
    tick();
    assert.equal(r[0xedf],6+armor*2,'Respawn HP');
  }
  // Falling off an elevated road holds the normal delay until the car is
  // returned to the track. It then spawns above the road and lands again.
  anchors.falling=fixture(()=>{
    r[0xb4b]=1;
    r[0xc82]=6;
    r[0xc35]=23;
    r[0x80]=13;
    r[0x84]=5;
  });
  for(let t=1;t<=125;t++){
    if(t===65)anchors.returning=Buffer.from(stock.save());
    tick(t===74);
    if(t===2)assert.deepEqual([r[0xc82],r[0x80],r[0x84]],[5,8,8]);
    if(t===17)assert.deepEqual([r[0xcc1],r[0xa1a],r[0xa1e],r[0xedf]],[10,1,1,0]);
    if(t===47 || t===62)assert.equal(r[0xed3],40,'Recovery delay advanced during return');
    if(t===65)assert.deepEqual([r[0xa1a],r[0xed3]],[0,3]);
    if(t===74){
      assert.deepEqual([r[0xedf],r[0xc7e],r[0xc29],r[0xc76]],[6,1,16,5]);
      frame(0);
    }
  }
  assert.equal(r[0xc7e],0,'Car did not land after recovery');
  console.log('PASS four pickup owners, HUD expiry, charges, repairs, oil, hazard and terrain damage, knockout credit, wreck and both respawn paths');
  return anchors;
}

// Use real editor rules and profiles to distinguish global armor changes
// from the independent Fleet curve. No saved family data is needed.
export function customEffects(stock,probe,library,step){
  const model=createEditorModel(library),values={...model.original};
  const health=[3,5,7,8],fleetHealth=[4,6,7,9];
  health.forEach((n,i)=>{values['upgrade.health.'+i]=n;});
  const drivers=[1,2].map(ability=>({name:'TEST '+ability,planet:'EARTH',role:0,bonus:[0,0,0,0],
    ability,portrait:Buffer.alloc(2080).toString('base64'),voice:''}));
  const pack=rulePack({...toRules(model,values),drivers});
  const fleet=fleetBytes({seats:[1,0,1,0],cars:[designs[0]]});
  for(const {m} of [stock,probe]){
    for(const [install,bytes] of [[m._rnr_assets,pack],[m._rnr_fleet,fleet]]){
      const p=m._malloc(bytes.length);
      assert.ok(p);
      m.HEAPU8.set(bytes,p);
      assert.ok(install(p,bytes.length),m.UTF8ToString(m._rnr_error()));
      m._free(p);
    }
  }
  for(let f=1;f<=5133;f++){
    if(f===4670)for(const {m} of [stock,probe]){
      assert.ok(m._rnr_profile(2,15,0,0));
      assert.ok(m._rnr_profile(3,16,0,0));
    }
    step(4,gridInput(f),true);
  }
  const r=stock.ram,grid=Buffer.from(stock.save()),tile=firstTile(r);
  assert.deepEqual([...r.slice(0xedf,0xee3)],[4,3,4,3]);
  // Remove one road cell under the entire grid. All four cars fall together
  // but arrive at different times and must regain their own armor.
  r[0xb4b]=1;
  r[0x1b00+58*16]=23;
  probe.restore(stock.save());
  for(let t=1;t<=100;t++){
    step(4,idle,true);
    if(t===2)assert.deepEqual([...r.slice(0xc82,0xc86)],[10,10,10,10]);
    if(t===34)assert.deepEqual([...r.slice(0xcc1,0xcc5)],[10,10,10,10]);
    if(t===64)assert.deepEqual([...r.slice(0xed3,0xed7)],[40,40,40,40]);
    if(t===90)assert.deepEqual([...r.slice(0xedf,0xee3)],[0,0,0,3]);
  }
  assert.deepEqual([...r.slice(0xedf,0xee3)],[4,3,4,3],'Armor after returning from gap');
  let rewound=0;
  for(let car=0;car<4;car++)for(let armor=0;armor<4;armor++){
    const cap=(car%2?health:fleetHealth)[armor];
    for(const pitCrew of [false,true])for(const kind of [cash,repair,0])
      checkEffect(car,armor,cap,pitCrew,kind);
  }
  function checkEffect(car,armor,cap,pitCrew,kind){
    stock.restore(grid);
    firstSpot(r,car);
    r[0x29c+car]=pitCrew?15:16;
    r[0xdfe+car]=armor;
    const boost=0xea9+car+4*r[0xe3b+car];
    r[boost]=0;
    if(kind){
      r[0xedf+car]=cap-1;
      insert(r,tile,kind);
    }else{
      r[0xedf+car]=0;
      r[0xed3+car]=1;
    }
    const anchor=Buffer.from(stock.save());
    probe.restore(anchor);
    const history=[];
    for(let t=0;t<3;t++){
      const {pcm,state}=step(4,idle,false);
      history.push([Buffer.from(pcm),Buffer.from(state)]);
    }
    assert.equal(r[0xedf+car],kind===cash&&!pitCrew?cap-1:cap,'Armor limit P'+(car+1));
    assert.equal(r[boost],Number(!!kind&&!pitCrew),'Reserve bonus P'+(car+1));
    assert.equal(stock.m._rnr_event(6+car),kind&0x3ff,'Pickup notice P'+(car+1));
    for(const e of [stock,probe])e.restore(anchor);
    for(const [audio,slot] of history){
      const {pcm,state}=step(4,idle,true);
      assert.ok(audio.equals(pcm) && slot.equals(state),'Changed custom effect on replay');
      rewound++;
    }
  }
  console.log('PASS Pit Crew, Reserve, Fleet and edited armor across four levels and four drivers');
  return rewound;
}
