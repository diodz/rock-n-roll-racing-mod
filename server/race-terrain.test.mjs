import test from 'node:test';
import assert from 'node:assert/strict';
import {createRaceViews} from '../scripts/race-views-reference.mjs';

test('both scrolling layers preserve palette, priority, transparent edges and live VRAM changes',()=>{
  const ram=new Uint8Array(0x20000), video=new Uint8Array(65536), colors=new Uint16Array(256);
  const race=createRaceViews(), look=125|(44<<8);
  const bg=0x0401, fg=0xc802;
  const black=0xff000000, red=0xff0000ff, blue=0xffff0000;
  colors[16+15]=31;
  colors[32+3]=31<<10;
  // Repeat a pair of tiles across the screen. The background uses all four
  // planes. The foreground flips both axes and overlaps the first pixel.
  for(let p=0x10000;p<0x10000+192*114;p+=2) ram[p]=2;
  ram[0x15dc0+2]=8;
  for(const off of [0,1,16,17]) video[0x8020+off]=0xc0;
  for(const wide of [false,true]) for(const priority of [false,true]) {
    const back=bg|(priority?0x2000:0);
    for(let i=0;i<8;i+=2) {
      ram.set([fg&255,fg>>8],0x189c0+i);
      ram.set([back&255,back>>8],0x189c8+i);
    }
    for(const visible of [true,false]) {
      video[0x804e]=video[0x804f]=visible?5:0;
      const view={};
      const pixels=new Uint32Array(race.driver(ram,video,colors,look,0,{wide,hd:true,view}));
      const y=103;
      assert.equal((view.top+y)&7,0);
      for(let x=0;x<view.width;x++) {
        const sub=(view.left+x)&7, pos=y*view.width+x;
        const front=visible && ((!priority && sub===0) || sub===2);
        assert.equal(pixels[pos],front?blue:sub<2?red:black);
        assert.equal(view.tiles[pos],front?fg:sub<2?back:65535);
      }
    }
  }
});
