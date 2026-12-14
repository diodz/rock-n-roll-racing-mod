import test from 'node:test';
import assert from 'node:assert/strict';
import {createRaceViews} from '../scripts/race-views-reference.mjs';

test('effect identities follow visible sprite tiles, subpixel flips and HUD priority',()=>{
  const ram=new Uint8Array(0x20000), video=new Uint8Array(65536), colors=new Uint16Array(256);
  const driver=createRaceViews();
  const look=128|(44<<8);
  ram[0xf11]=1;
  ram[0xf41]=1;
  ram[0x1211]=0;
  ram.fill(255,0x13fa,0x140a);
  for(const [tile,bank,assetX,assetY] of [[0x40,1,0,0],[0x66,1,48,16],[0xc0,0,0,64],
    [0xe2,0,16,80],[0x4c,0,0,96],[0x4e,0,16,96]]) {
    ram[0x11b1]=tile;
    for(const flip of [0,64,128,192]) {
      ram[0x11e1]=0x30|bank|flip;
      video.fill(255,0x4000,0x7800);
      const view={};
      driver.driver(ram,video,colors,look,0,{hd:true,wide:true,view});
      for(let j=0;j<16;j++) for(let i=0;i<16;i++) {
        const at=(100+j)*342+171+i;
        const x=assetX+(flip&64 ? 15-i : i);
        const y=assetY+(flip&128 ? 15-j : j);
        assert.equal(view.effects[at],x|(y<<7)|(flip<<8));
        assert.equal(view.tiles[at],65535);
        assert.equal(view.owners[at],0);
      }
      // Raise the same effect to row 8, underneath the equipment icon.
      ram[0x1031]=92;
      const hidden={};
      driver.driver(ram,video,colors,look,0,{hd:true,wide:true,view:hidden});
      assert.equal(hidden.effects[342*8+171],65535);
      ram[0x1031]=0;
    }
  }
});
