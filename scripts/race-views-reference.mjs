// Independent reference for graphics parity and offline asset extraction only.
import { drawRaceHud } from './race-hud-reference.mjs';

// The original VRAM scroll buffers hold only the first two cameras. Look up
// the track in the live course maps instead, just as $80:F7F0 does. Each
// driver sees the same simulation, including offscreen items and vehicles.
const word=(r,i)=>r[i] | (r[i+1]<<8);
const signed=(r,i)=>(word(r,i)<<16)>>16;
const fixed=(r,i)=>signed(r,i+1)+r[i]/256;
const rgb=v=>(v<<3)|(v>>2);
const W=256, WIDE=342, HEIGHT=224, HALF=HEIGHT/2;
const bases=[0,6,0x60,0x66];
const priorities=[2,4,7,10];
const approach=(n,target,step)=>n+Math.max(-step,Math.min(step,target-n));
const terrainRows=1024*8;

// Expand each planar byte into the low bit of eight 4-bit pixels.
// The second lookup table handles horizontal flips.
const spread=new Uint32Array(256), reversed=new Uint32Array(256);
for(let n=0;n<256;n++) for(let i=0;i<8;i++) {
  spread[n]|=((n>>(7-i))&1)<<(4*i);
  reversed[n]|=((n>>i)&1)<<(4*i);
}
function tileRow(bytes,k,table) {
  return table[bytes[k]] | (table[bytes[k+1]]<<1) |
    (table[bytes[k+16]]<<2) | (table[bytes[k+17]]<<3);
}

// Native sprite uploads in VRAM. The presentation atlas has three bands
// (tiles-80, 82 and 68) stacked at rows 0, 64 and 96. Store source
// coordinates in seven bits each, followed by X and Y subpixel flips.
function effectCell(addr) {
  let tile;
  if(addr>=0x6800 && addr<0x7800) tile=(addr-0x6800)>>5;
  else if(addr>=0x5800 && addr<0x6000) tile=128+((addr-0x5800)>>5);
  // Only the top two rows of the 32x32 shadow contain opaque pixels.
  else if(addr>=0x4980 && addr<0x4a00) tile=192+((addr-0x4980)>>5);
  else if(addr>=0x4b80 && addr<0x4c00) tile=208+((addr-0x4b80)>>5);
  else return 65535;
  return ((tile&15)<<3) | ((tile>>4)<<10);
}

export function createRaceViews() {
  const rows=new Int32Array(2*terrainRows);
  const palette=new Uint32Array(256);
  const depth=new Uint8Array(WIDE*HEIGHT);
  const offsets=Array(4).fill(null), splitOffsets=Array(4).fill(null);
  let output, ram, vram, height, width, scene, tiles, owners, effects, poses;

  // Sprites and the HUD share the packed row decoder with the terrain.
  function blit(x,y,addr,pal,flipX,flipY,priority,hud=false,owner=0,effect=0xffff) {
    if(x>=width || y>=height || x<=-8 || y<=-8) return;
    const table=flipX?reversed:spread;
    for(let j=Math.max(0,-y);j<8 && y+j<height;j++) {
      const k=addr+2*(flipY?7-j:j);
      const row=hud ? (table[vram[k]] | (table[vram[k+1]]<<1)) : tileRow(vram,k,table);
      if(!row) continue;
      for(let i=Math.max(0,-x);i<8 && x+i<width;i++) {
        const at=(y+j)*width+x+i;
        const pixel=(row>>>(4*i))&15;
        if(pixel && priority>=depth[at]) {
          output[at]=palette[pal+pixel];
          depth[at]=priority;
          // Only the winning opaque source can be replaced by a pack.
          // The HUD clears all three identities on its opaque pixels.
          if(tiles) {
            tiles[at]=0xffff;
            owners[at]=owner;
            effects[at]=effect===65535 ? 65535 :
              effect | (flipX?0x4000+7-i:i) | (flipY?0x8000+((7-j)<<7):j<<7);
          }
        }
      }
    }
  }

  // Both terrain layers share the same scroll. Read their cells together
  // and write each winning pixel once. The sprite/HUD pass comes later.
  function terrain(left,top) {
    for(let y=-(top&7),row=top>>3;y<height;y+=8,row++) {
      // Outside the 192 × 57 metatile map, $80:E7E1 and $80:E998
      // alternate two pairs of four-tile rows, even at negative Y.
      const edge=4+(row&3)*2;
      const first=Math.max(0,-y), last=Math.min(8,height-y);
      for(let x=-(left&7),col=left>>3;x<width;x+=8,col++) {
        const outside=col<0 || col>=384 || row<0 || row>=114;
        const p=row*192+(col>>2)*2;
        const base=0x189c0+(col&3)*2;
        const bgRef=outside?edge:word(ram,0x10000+p), fgRef=outside?edge:word(ram,0x3500+p);
        const bg=word(ram,base+word(ram,0x15dc0+bgRef)), fg=word(ram,base+word(ram,0x15dc0+fgRef));
        // A priority background beats an ordinary foreground cell.
        const bgDepth=bg&0x2000?8:5, fgDepth=fg&0x2000?9:6;
        const front=bgDepth>fgDepth ? bg : fg, back=bgDepth>fgDepth ? fg : bg;
        const frontDepth=Math.max(bgDepth,fgDepth), backDepth=Math.min(bgDepth,fgDepth);
        const frontRow=(front&1023)*8+(front&0x4000?terrainRows:0);
        const backRow=(back&1023)*8+(back&0x4000?terrainRows:0);
        const frontPal=((front>>10)&7)*16, backPal=((back>>10)&7)*16;
        const start=Math.max(0,-x), end=Math.min(8,width-x);
        for(let j=first;j<last;j++) {
          let a=rows[frontRow+(front&0x8000?7-j:j)], b=rows[backRow+(back&0x8000?7-j:j)];
          a >>>= 4*start;
          b >>>= 4*start;
          let pos=(y+j)*width+x+start;
          for(let i=start;i<end;i++,pos++,a >>>= 4,b >>>= 4) {
            if(a&15) {
              output[pos]=palette[frontPal+(a&15)];
              depth[pos]=frontDepth;
              if(tiles) tiles[pos]=front;
            } else if(b&15) {
              output[pos]=palette[backPal+(b&15)];
              depth[pos]=backDepth;
              if(tiles) tiles[pos]=back;
            } else {
              output[pos]=palette[0];
              depth[pos]=0;
              if(tiles) tiles[pos]=0xffff;
            }
          }
        }
      }
    }
  }
  function hudTile(x,y,cell) {
    blit(x,y,0x6000+(cell&1023)*16,((cell>>10)&7)*4,cell&0x4000,cell&0x8000,11,true);
  }
  function sprite(x,y,size,tile,attr,owner=0,fx=false) {
    if(x>=width || y>=height || x+size<=0 || y+size<=0) return;
    const base=attr&1?0x6000:0x4000, pal=128+(attr&14)*8;
    const flipX=attr&64, flipY=attr&128;
    const priority=priorities[(attr>>4)&3];
    for(let j=0;j<size;j+=8) for(let i=0;i<size;i+=8) {
      const n=((tile+2*j)&240)|((tile+(i>>3))&15);
      const addr=base+n*32;
      blit(x+(flipX?size-8-i:i),y+(flipY?size-8-j:j),addr,pal,flipX,flipY,priority,
        false,owner,fx && effects ? effectCell(addr) : 65535);
    }
  }
  function vehicle(car,x,y) {
    if(ram[0xc86+car] || (!ram[0xedf+car] && !ram[0xcc1+car])) return;
    const flip=ram[0xb3b+car]!==0, attr=0x30+2*car+(flip?64:0);
    x+=(ram[0xb50+car]<<24)>>24;
    y-=ram[0xa45+car];
    if(x>=width || y>=height || x<=-48 || y<=-48) return;
    const tile=bases[car];
    if(scene) {
      // $80:D475 requests a pose before upload. Use the native VRAM match
      // when available. Poses 45–49 are the shared crash frames.
      const model=ram[0xdf2+car], pose=ram[0xb37+car];
      const frame=poses?.[car] ?? (pose>=45 ? 180+pose : model*45+pose);
      scene.cars.push({car,x,y,model,heading:ram[0xc7a+car]&31,flip,frame:frame<230?frame:-1,
        paint:ram[0x2a2+car],hp:ram[0xedf+car],jump:ram[0xa45+car],boost:ram[0xe5b+car],
        speed:(ram[0x48+car]<<24)>>24});
    }
    sprite(x+(flip?16:0),y,32,tile,attr,car+1);
    sprite(x+(flip?0:32),y,16,tile+4,attr,car+1);
    sprite(x+(flip?0:32),y+16,16,tile+36,attr,car+1);
    for(let i=0;i<3;i++) sprite(x+(flip?2-i:i)*16,y+32,16,tile+64+2*i,attr,car+1);
  }
  function camera(car,look,seats,target,w=W,metadata,maxHp,pickup) {
    output=target;
    width=w;
    height=output.length/width;
    scene=metadata;
    tiles=scene?.tiles;
    owners=scene?.owners;
    effects=scene?.effects;
    if(tiles) effects.fill(0xffff);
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
    // Keep the horizontal lead in original game units so changing aspect
    // ratio during a race never introduces camera lag or shifts the center.
    const originX=prev?approach(prev.x,tx,step):tx, y=prev?approach(prev.y,ty,step):ty;
    history[car]={x:originX,y,tick};
    const x=originX+(width-W)/2;
    const left=Math.floor(2*cx)+456-x,top=Math.floor(cy)+324-y+1;
    if(scene) Object.assign(scene,{car,left,top,width,height,x,y,planet:ram[0x299],track:ram[0x13bf],cars:[],sprites:[]});
    terrain(left,top);
    // The game sorts cars into four groups of six OAM entries each.
    for(let slot=18;slot>=0;slot-=6) for(let i=0;i<4;i++) {
      if(ram[0xb3f+i]!==slot) continue;
      vehicle(i,x+2*Math.floor(fixed(ram,0xdc+i*3)-cx),y+Math.floor(fixed(ram,0xee+i*3)-cy));
    }
    for(let k=46;k>=0;k-=2) {
      if(!ram[0xf11+k]) continue;
      const handler=word(ram,0xf41+k);
      if(handler===0x8aba || handler===0x8b18 || handler===0x8b27) continue;
      const sx=x+2*Math.floor(fixed(ram,0xf72+2*k)-cx);
      const sy=y+Math.floor(fixed(ram,0xfd2+2*k)-cy)-signed(ram,0x1031+k);
      const size=ram[0x1211+k]&1?32:16, tile=ram[0x11b1+k],attr=ram[0x11e1+k];
      if(scene && sx<width && sx+size>0 && sy<height && sy+size>0)
        scene.sprites.push({slot:k/2,x:sx,y:sy,size,tile,attr});
      sprite(sx,sy,size,tile,attr,0,true);
    }
    drawRaceHud(ram,vram,car,hudTile,sprite,seats,x,y,full,width,scene,maxHp,pickup);
  }
  function prepare(memory,video,colors) {
    // Decode repeated terrain tiles once per view. Read from live VRAM to
    // include animated tiles and replacements even on a paused redraw.
    for(let tile=0;tile<1024;tile++) {
      for(let y=0;y<8;y++) {
        const k=0x8000+32*tile+2*y, row=8*tile+y;
        const bits=tileRow(video,k,spread);
        if(rows[row]===bits) continue;
        rows[row]=bits;
        rows[row+terrainRows]=tileRow(video,k,reversed);
      }
    }
    ram=memory;
    vram=video;
    for(let i=0;i<256;i++) {
      const c=colors[i];
      palette[i]=0xff000000|rgb(c&31)|(rgb((c>>5)&31)<<8)|(rgb((c>>10)&31)<<16);
    }
  }
  return {
    reset(){offsets.fill(null);splitOffsets.fill(null);},
    driver(memory,video,colors,look,car,options) {
      if(!Number.isInteger(car) || car<0 || car>3) throw new RangeError('Expected car index 0 through 3');
      prepare(memory,video,colors);
      poses=options?.poses;
      // The caller may transfer this buffer to a different worker.
      const w=options?.wide ? WIDE : W;
      const frame=new Uint32Array(w*HEIGHT);
      if(options?.hd && options.view) {
        options.view.tiles=new Uint16Array(frame.length);
        options.view.owners=new Uint8Array(frame.length);
        options.view.effects=new Uint16Array(frame.length);
      }
      camera(car,look,options?.count??4,frame,w,options?.view,options?.maxHp,options?.pickup);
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
