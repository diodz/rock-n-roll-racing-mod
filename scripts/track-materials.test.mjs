import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import test from 'node:test';
import {materialTable,materials} from '../web/track-materials.js';
import {landmarkPixels} from '../web/landmark-art.js';
import {surfaces} from '../web/surface-art.js';
import {finishLine} from '../web/race-views.js';

const worlds=['chem-vi','drakonis','bogmire','new-mojave','nho','inferno'];
const counts=[859,915,988,1014,969,943];
const finish=[283,341,276,301,273,247],lip=[297,352,288,313,290,263];
const spill=[819,878,950,974,930,906],arrow=[842,899,971,997,952,926];
const art=[132,184,142,155,136,147];
const assets=new URL('../.local/assets/',import.meta.url);
const read=path=>readFileSync(new URL(path,assets));

test('Every terrain ID resolves to a material and the ten pickup slots stay separate',()=>{
  const kinds=new Set(Object.values(materials));
  for(const p of worlds.keys()){
    const table=materialTable(p);
    assert.equal(table.byteLength,1024);
    const lookup=id=>table[id];
    for(let i=0;i<1024;i++){
      if(i>=counts[p])assert.equal(lookup(i),0);
      else assert.ok(kinds.has(lookup(i)),worlds[p]+' '+i);
      assert.equal(lookup(i)===materials.finish,i>=finish[p] && i<lip[p]);
    }
    assert.equal(lookup(lip[p]),materials.lip);
    assert.equal(lookup(spill[p]),materials.spill);
    assert.equal(lookup(arrow[p]),materials.arrow);
    assert.equal(lookup(counts[p]-1),materials.arrow);
  }
  assert.ok(materialTable(6).every(v=>v===0));
  for(const [p,id] of [[1,313],[2,242],[3,287],[4,260],[5,236]])
    assert.equal(materialTable(p)[id],materials.bank);
});

test('Hand-drawn accents are deterministic, nonempty 6× tiles with room for the game palette',()=>{
  for(const p of worlds.keys()){
    const tiles=landmarkPixels(p);
    assert.equal(tiles.size,art[p]);
    assert.deepEqual(tiles,landmarkPixels(p));
    for(const [id,pixels] of tiles){
      assert.ok(id>=0 && id<counts[p] && !surfaces[p].includes(id));
      assert.ok(pixels instanceof Uint32Array);
      assert.equal(pixels.length,48*48);
      assert.ok(pixels.some(Boolean) && pixels.includes(0),worlds[p]+' '+id);
    }
  }
});

test('Both map planes on all 36 courses use the expected sets, including mirrored art',
  {skip:!existsSync(new URL('planets/chem-vi/planet.json',assets)) && 'Requires the private extracted catalog'},()=>{
  const courses=new Set();
  for(const [p,name] of worlds.entries()){
    const planet=JSON.parse(read('planets/'+name+'/planet.json'));
    assert.equal(planet.tiles,counts[p]);
    const tiles=landmarkPixels(p),seen=new Set(),kinds=materialTable(p);
    let mirrored=0;
    for(const track of planet.tracks){
      courses.add(track);
      const dir='tracks/'+String(track).padStart(2,'0')+'/';
      const {startCell,cells}=JSON.parse(read(dir+'layout.json'));
      const cell=cells[startCell];
      const line=finishLine(startCell,cell.type,cell.bytes[3]);
      let checkerArea=0;
      for(const plane of ['front','back']){
        const map=read(dir+plane+'.tiles');
        assert.equal(map.length,384*114*2);
        for(let i=0;i<map.length;i+=2){
          const word=map.readUInt16LE(i),id=word&1023;
          assert.ok(id<counts[p] || id>=1014);
          seen.add(id);
          if((word&0xc000) && tiles.has(id))mirrored++;
          if(plane==='front' && kinds[id]===materials.finish){
            const x=8*((i/2)%384)-line.x,y=8*Math.floor(i/768)-line.y;
            for(let v=.5;v<8;v++)for(let u=.5;u<8;u++){
              const b=4*line.sign*(y+v);
              if(Math.abs(x+u+b)<32 && Math.abs(x+u-b)<128)checkerArea++;
            }
          }
        }
      }
      assert.equal(checkerArea,2048,'Missing part of the finish stripe on track '+track);
    }
    for(const id of tiles.keys())assert.ok(seen.has(id),name+' missing art '+id);
    assert.ok(mirrored>0,name);
  }
  assert.equal(courses.size,36);
});
