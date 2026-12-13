import { drawRaceHud } from './race-hud.js';

// The original VRAM scroll buffers hold only the first two cameras. Look up
// the track in the live course maps instead, just as $80:F7F0 does. Each
// driver sees the same simulation, including offscreen items and vehicles.
const word=(r,i)=>r[i] | (r[i+1]<<8);
const signed=(r,i)=>(word(r,i)<<16)>>16;
const fixed=(r,i)=>signed(r,i+1)+r[i]/256;
const rgb=v=>(v<<3)|(v>>2);
const W=256, HEIGHT=224, HALF=HEIGHT/2;
const bases=[0,6,0x60,0x66];
const priorities=[2,4,7,10];
const approach=(n,target,step)=>n+Math.max(-step,Math.min(step,target-n));

export function createRaceViews() {
  const palette=new Uint32Array(256);
  const depth=new Uint8Array(W*HEIGHT);
  const offsets=Array(4).fill(null), splitOffsets=Array(4).fill(null);
  let output, ram, vram, height;

  // Draw a single planar tile, clipping to the current viewport.
  function blit(x,y,addr,pal,flipX,flipY,priority,hud=false) {
    if(x>=W || y>=height || x<=-8 || y<=-8) return;
    for(let j=Math.max(0,-y);j<8 && y+j<height;j++) {
      const k=addr+2*(flipY?7-j:j);
      const a=vram[k], b=vram[k+1], c=hud?0:vram[k+16], d=hud?0:vram[k+17];
      if(!(a|b|c|d)) continue;
      for(let i=Math.max(0,-x);i<8 && x+i<W;i++) {
        const at=(y+j)*W+x+i;
        if(priority<depth[at]) continue;
        const bit=flipX?i:7-i;
        const pixel=((a>>bit)&1)|(((b>>bit)&1)<<1)|(((c>>bit)&1)<<2)|(((d>>bit)&1)<<3);
        if(pixel) {
          output[at]=palette[pal+pixel];
          depth[at]=priority;
        }
      }
    }
  }

  function terrain(base,priority,left,top) {
    for(let y=-(top&7),row=top>>3;y<height;y+=8,row++) {
      // Outside the 192 × 57 metatile map, $80:E7E1 and $80:E998
      // alternate two pairs of four-tile rows, even at negative Y.
      const edge=4+(row&3)*2;
      for(let x=-(left&7),col=left>>3;x<W;x+=8,col++) {
        const ref=col<0 || col>=384 || row<0 || row>=114
          ? edge
          : word(ram,base+row*192+(col>>2)*2);
        const cell=word(ram,0x189c0+word(ram,0x15dc0+ref)+(col&3)*2);
        blit(x,y,0x8000+(cell&1023)*32,((cell>>10)&7)*16,
          cell&0x4000,cell&0x8000,priority+(cell&0x2000?3:0));
      }
    }
  }
  function hudTile(x,y,cell) {
    blit(x,y,0x6000+(cell&1023)*16,((cell>>10)&7)*4,cell&0x4000,cell&0x8000,11,true);
  }
  function sprite(x,y,size,tile,attr) {
    if(x>=W || y>=height || x+size<=0 || y+size<=0) return;
    const base=attr&1?0x6000:0x4000, pal=128+(attr&14)*8;
    const flipX=attr&64, flipY=attr&128;
    const priority=priorities[(attr>>4)&3];
    for(let j=0;j<size;j+=8) for(let i=0;i<size;i+=8) {
      const n=((tile+2*j)&240)|((tile+(i>>3))&15);
      blit(x+(flipX?size-8-i:i),y+(flipY?size-8-j:j),base+n*32,pal,flipX,flipY,priority);
    }
  }
  function vehicle(car,x,y) {
    if(ram[0xc86+car] || (!ram[0xedf+car] && !ram[0xcc1+car])) return;
    const flip=ram[0xb3b+car]!==0, attr=0x30+2*car+(flip?64:0);
    x+=(ram[0xb50+car]<<24)>>24;
    y-=ram[0xa45+car];
    const tile=bases[car];
    sprite(x+(flip?16:0),y,32,tile,attr);
    sprite(x+(flip?0:32),y,16,tile+4,attr);
    sprite(x+(flip?0:32),y+16,16,tile+36,attr);
    for(let i=0;i<3;i++) sprite(x+(flip?2-i:i)*16,y+32,16,tile+64+2*i,attr);
  }
  function camera(car,look,seats,target) {
    output=target;
    height=output.length/W;
    const cx=fixed(ram,0xdc+3*car),cy=fixed(ram,0xee+3*car);
    // $80:C662 uses twice the vertical lead in solo mode, centered at
    // 100 instead of 44. $0C56 increments once per vehicle update. Use
    // it to keep camera motion independent of how often a frame is drawn.
    const full=height===HEIGHT;
    const history=full?offsets:splitOffsets;
    const prev=history[car], tick=ram[0xc56];
    const tx=look&255, splitY=look>>8;
    const ty=full ? 100+2*(splitY-44) : splitY;
    const step=prev ? 2*((tick-prev.tick)&255) : 0;
    const x=prev?approach(prev.x,tx,step):tx, y=prev?approach(prev.y,ty,step):ty;
    history[car]={x,y,tick};
    depth.fill(0,0,output.length);
    output.fill(palette[0]);
    const left=Math.floor(2*cx)+456-x,top=Math.floor(cy)+324-y+1;
    terrain(0x10000,5,left,top);
    terrain(0x3500,6,left,top);
    // The game sorts cars into four groups of six OAM entries each.
    for(let slot=18;slot>=0;slot-=6) for(let i=0;i<4;i++) {
      if(ram[0xb3f+i]!==slot) continue;
      vehicle(i,x+2*Math.floor(fixed(ram,0xdc+i*3)-cx),y+Math.floor(fixed(ram,0xee+i*3)-cy));
    }
    for(let k=46;k>=0;k-=2) {
      if(!ram[0xf11+k]) continue;
      const handler=word(ram,0xf41+k);
      if(handler===0x8aba || handler===0x8b18 || handler===0x8b27) continue;
      sprite(x+2*Math.floor(fixed(ram,0xf72+2*k)-cx),
        y+Math.floor(fixed(ram,0xfd2+2*k)-cy)-signed(ram,0x1031+k),
        ram[0x1211+k]&1?32:16,ram[0x11b1+k],ram[0x11e1+k]);
    }
    drawRaceHud(ram,vram,car,hudTile,sprite,seats,x,y,full);
  }
  function prepare(memory,video,colors) {
    ram=memory;
    vram=video;
    for(let i=0;i<256;i++) {
      const c=colors[i];
      palette[i]=0xff000000|rgb(c&31)|(rgb((c>>5)&31)<<8)|(rgb((c>>10)&31)<<16);
    }
  }
  return {
    reset(){offsets.fill(null);splitOffsets.fill(null);},
    driver(memory,video,colors,look,car) {
      if(!Number.isInteger(car) || car<0 || car>3) throw new RangeError('Expected car index 0 through 3');
      prepare(memory,video,colors);
      // The caller may transfer this buffer to a different worker.
      const frame=new Uint32Array(W*HEIGHT);
      camera(car,look,4,frame);
      return frame.buffer;
    },
    render(memory,video,colors,look3,look4,seats) {
      prepare(memory,video,colors);
      const frame=new Uint32Array(W*HEIGHT);
      camera(2,look3,seats,frame.subarray(0,W*HALF));
      camera(3,look4,seats,frame.subarray(W*HALF));
      frame.fill(0xff000000,W*(HALF-2),W*(HALF+2));
      return frame.buffer;
    }
  };
}
