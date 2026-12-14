// US cartridge resource directory at $93:8000. Each offset in the directory
// advances to the next LoROM bank after 32 KiB ($80:8320).
const word = (bytes, p) => bytes[p] | (bytes[p+1] << 8);
const directory = 0x98000;

// The game's LZSS decoder at $80:83D9 uses a zero-filled 4 KiB ring.
// Backreferences are absolute ring indices and may overlap their output.
function unpack(rom, id) {
  const entry = directory + id*4;
  let pos = directory + word(rom, entry+2)*0x8000 + word(rom, entry);
  const size = word(rom, pos);
  if (!size || pos+2 >= rom.length) throw Error('Missing showroom resource.');
  pos += 2;
  const bytes = new Uint8Array(size);
  let n = 0;
  while (n < size) {
    const flags = rom[pos++];
    for (let bit=1; bit<=128 && n<size; bit<<=1) {
      if (flags & bit) {
        bytes[n++] = rom[pos++];
      } else {
        const pair = word(rom, pos);
        pos += 2;
        const from = pair & 4095;
        const distance = ((n-from-1) & 4095) + 1;
        const end = Math.min(size, n + (pair>>12) + 3);
        while (n < end) {
          bytes[n] = n < distance ? 0 : bytes[n-distance];
          n++;
        }
      }
      if (pos > rom.length) throw Error('Truncated showroom resource.');
    }
  }
  return bytes;
}

const expand = n => (n<<3) | (n>>2);
function color(bytes, offset) {
  const c = word(bytes, offset);
  return [expand(c&31), expand((c>>5)&31), expand((c>>10)&31)];
}
export function palette(bytes) {
  return Array.from({length:bytes.length/2}, (_,i) => color(bytes,2*i));
}

function carPalettes(rom) {
  const common = palette(unpack(rom, 0x21)).slice(0,32);
  const paints = palette(unpack(rom, 0x25));
  return Array.from({length:9}, (_,id) => {
    const colors = common.slice();
    // The garage ($81:953F) supplies full paint ramps for five colors.
    const offset = id<6 ? rom[0x9570+id] : 255;
    if (offset!==255) {
      for (let i=0; i<16; i++) colors[16+i] = paints[offset/2+i];
    } else {
      // Other drivers use the track palette ($80:CD91). Interpolate its
      // five paint shades while preserving the garage's metal highlights.
      const shades = Array.from({length:5}, (_,i) => color(rom,0x590d+id*32+2*(i+1)));
      shades.push([0,0,0]);
      for (let i=0; i<14; i++) {
        const t = i*5/14, k = Math.floor(t);
        colors[16+i] = shades[k].map((c,j) => Math.round(c+(shades[k+1][j]-c)*(t-k)));
      }
    }
    return colors;
  });
}

// SNES tiles store pairs of color planes in successive 16-byte blocks.
// Also used in the worker to match visible artwork against the actual
// native frame. It never requires a canvas or transfers private data.
function decodePicture(tiles, map, colors, size=64) {
  const width = map ? 224 : size, height = map ? 120 : size;
  const planes = map ? 8 : 4;
  const pixels = new Uint32Array(width*height);
  let left=width, top=height, right=-1, bottom=-1;
  for (let y=0; y<height; y++) {
    for (let x=0; x<width; x++) {
      // The garage's shared background occupies $A3 tiles. Only the
      // vehicle tiles in columns 2–29, rows 11–25 belong to the model.
      const tile = map
        ? word(map,2*((11+(y>>3))*32+2+(x>>3))) - 0xa3
        : (y>>3)*(size>>3)+(x>>3);
      if (tile<0) continue;
      const address = tile*8*planes + (y&7)*2;
      let index = 0;
      for (let p=0; p<planes; p++) {
        const bits = tiles[address+(p>>1)*16+(p&1)];
        index |= ((bits>>(7-(x&7)))&1)<<p;
      }
      if (!index) continue;
      const rgb = colors[index];
      pixels[y*width+x] = 0xff000000 | rgb[2]<<16 | rgb[1]<<8 | rgb[0];
      left=Math.min(left,x);
      right=Math.max(right,x);
      top=Math.min(top,y);
      bottom=Math.max(bottom,y);
    }
  }
  return {pixels,left,top,right,bottom,width,height};
}
function picture(tiles, map, colors) {
  const {pixels,left,top,right,bottom,width,height}=decodePicture(tiles,map,colors);
  const canvas = typeof OffscreenCanvas === 'function'
    ? new OffscreenCanvas(width,height) : document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(width,height);
  image.data.set(new Uint8Array(pixels.buffer));
  ctx.putImageData(image,0,0);
  return {canvas,left,top,width:right-left+1,height:bottom-top+1};
}

function draw(ctx, source, x, y, w, h) {
  const {canvas,left,top,width,height} = source;
  const scale = Math.min(w/width,h/height);
  const dw = Math.floor(width*scale), dh = Math.floor(height*scale);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(canvas,left,top,width,height,Math.round(x+(w-dw)/2),Math.round(y+(h-dh)/2),dw,dh);
  ctx.restore();
}

// The worker reads the embedded data in place. Only the decoded tiles,
// maps and colors used by the garage cross back to the rendering thread.
export function decodeShowroom(bytes,override,custom=[]) {
  if (bytes.length!==0x100000) throw Error('Expected a 1 MiB US cartridge.');
  const portrait=id=>override?.(id,2048) ?? unpack(bytes,id);
  const colors=id=>palette(override?.(id,32) ?? unpack(bytes,id));
  const drivers = Array.from({length:7}, (_,i) => ({
    tiles:portrait(0x3f+i), colors:colors(0x46+i)
  }));
  // The results screen uses one portrait per planet followed by Rip and
  // Shred. The last two share the same tiles with different palettes.
  for(let i=0; i<8; i++) drivers.push({
    tiles:i===7?drivers.at(-1).tiles:portrait(0x4d+i),
    colors:colors(0x54+i)
  });
  for(const {face,hd} of custom)drivers.push({tiles:face.slice(0,2048),colors:palette(face.subarray(2048)),hd});
  const models = Array.from({length:5}, (_,i) => ({
    tiles:unpack(bytes,0x26+i), map:unpack(bytes,0x2b+i), images:[]
  }));
  return {drivers,models,paints:carPalettes(bytes)};
}

export function createShowroom({drivers,models,paints}) {
  return {
    hero(ctx,index,x,y,w,h) {
      const hero = drivers[index];
      hero.image ??= picture(hero.tiles,null,hero.colors);
      draw(ctx,hero.image,x,y,w,h);
    },
    car(ctx,index,x,y,w,h,paint=4) {
      const car = models[index];
      if (!Number.isInteger(paint) || !paints[paint]) paint=4;
      car.images[paint] ??= picture(car.tiles,car.map,paints[paint]);
      draw(ctx,car.images[paint],x,y,w,h);
    }
  };
}

// Title choices and shop equipment use 16-column, 4-plane OBJ sheets.
// Their layout and palette selection match assetlib.inventory.
function menuSprites(rom) {
  const labels=[], parts=new Map(), sheets=new Map();
  function sheet(id) {
    if(!sheets.has(id)) sheets.set(id,unpack(rom,id));
    return sheets.get(id);
  }
  function read(id,pal,row,tile,width,height,crop=false,columns=16) {
    const data=sheet(id), colors=sheet(pal), pixels=new Uint32Array(width*height);
    let left=width,right=0,top=height,bottom=0;
    for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
      const p=(tile+columns*(y>>3)+(x>>3))*32+(y&7)*2, shift=7-(x&7);
      const n=(data[p]>>shift&1)|((data[p+1]>>shift&1)<<1)|
        ((data[p+16]>>shift&1)<<2)|((data[p+17]>>shift&1)<<3);
      if(!n) continue;
      const [r,g,b]=color(colors,32*row+2*n);
      pixels[y*width+x]=0xff000000 | b<<16 | g<<8 | r;
      left=Math.min(left,x); right=Math.max(right,x+1);
      top=Math.min(top,y); bottom=Math.max(bottom,y+1);
    }
    if(!crop) return {pixels,width,height};
    const w=right-left,h=bottom-top,result=new Uint32Array(w*h);
    for(let y=0;y<h;y++) result.set(pixels.subarray((y+top)*width+left,(y+top)*width+right),w*y);
    return {pixels:result,width:w,height:h,left,top};
  }
  for(const source of [0x7d,0x7e]) for(let i=0;i<3;i++) {
    const id='label-'+source.toString(16)+'-'+i;
    const ref=read(source,0x7f,0,(source===0x7d?128:0)+48*i,128,16,true);
    labels.push({id,ref,x:80+ref.left,y:120+24*i+ref.top});
  }
  for(let i=0;i<24;i++) {
    const row=i>>2, level=i&3, slot=i-16;
    const label=slot<0?word(rom,0x9667+2*[0,2,1,3][row])+level:0x34+slot;
    const tile=slot<0?row*64+4*level:rom[0x9b8e+slot];
    const attr=rom[slot<0?0x9b82+level:0x9b86+slot];
    const ref=read(slot<0?0x22:0x23,0x24,(attr>>1)&7,tile,32,32);
    parts.set((attr&15)*256+tile,{id:'part-'+label.toString(16),ref});
  }
  return {labels,parts,merchant:read(0x1c,0x1d,0,0,64,64,false,8)};
}

// The family editor renders the same local resources at their original size.
export {decodePicture, menuSprites};

// Identify only native compositions we can verify. The player banners,
// fading palettes and moving part icons are already in the finished frame.
// A packed replacement may touch only pixels still owned by its source.
export function createMenuScenes({drivers,models,paints},rom) {
  const cache=new Map();
  const showroomFrames=new Map();
  let displayedHero;
  let sprites;
  const voices=drivers.map((_,i)=>i<7?rom[0xaf28+i]:i<13?rom[0x4356+i-7]:i<15?25+i-13:40+i-15);
  function visible(art,rgba,id,paint,x,y) {
    if(x<0 || y<0 || x>=256 || y>=224) return false;
    const src=paint==null?drivers[id]:models[id];
    if(!src || paint!=null && !paints[paint]) return false;
    const key=paint==null?'hero-'+id:'car-'+id;
    const ref=key+'/'+paint;
    if(!cache.has(ref)) cache.set(ref,decodePicture(src.tiles,src.map,src.colors??paints[paint]));
    return match(art,rgba,key,cache.get(ref),x,y,paint);
  }
  function match(art,rgba,id,{pixels,width,height},x,y,paint,flip=false) {
    if(x>=256 || y>=224) return false;
    const mask=new Uint8Array(pixels.length);
    let total=0, found=0;
    for(let j=0;j<height && y+j<224;j++) {
      for(let i=0;i<width && x+i<256;i++) {
        const at=j*width+i, src=flip ? j*width+width-1-i : at;
        if(!pixels[src]) continue;
        total++;
        if(pixels[src]===rgba[(y+j)*256+x+i]) {
          mask[at]=1;
          found++;
        }
      }
    }
    if(!found || found<total*.75) return false;
    art.push({id,x,y,width,height,paint,mask,flip});
    return true;
  }
  // The dealer ($81:8D2C) centers each rotating 48px model in a 64px
  // object. Live rotation and the upload do not always advance together.
  // Match the completed frame instead of predicting it from a timer.
  function dealer(r,rgba,art,slot) {
    const model=r[0xdf2+slot], paint=r[0xe2d+slot];
    if(model>=5 || paint>=9) return;
    const p=0x1402+slot*4,x=r[p]+8,y=r[p+1]+8,flip=!!(r[p+3]&64);
    if(x>208 || y>176) return;
    const key=model*9+paint;
    if(!showroomFrames.has(key)) {
      const colors=Array.from({length:16},(_,k)=>color(rom,0x590d+32*(paint>=6 && k>=6?0:paint)+2*k));
      showroomFrames.set(key,Array.from({length:45},(_,i)=>{
        const frame=model*45+i, addr=0x50000+frame*0x480;
        return decodePicture(rom.subarray(addr,addr+0x480),null,colors,48);
      }));
    }
    const frames=showroomFrames.get(key);
    let best=-1,score=.75;
    // Sample every fourth scanline to identify the pose. Match all pixels
    // again to protect the claw, text and other objects over the model.
    for(let i=0;i<frames.length;i++) {
      const {pixels}=frames[i];
      let found=0,total=0;
      for(let j=2;j<48;j+=4) for(let k=0;k<48;k++) {
        const c=pixels[j*48+k];
        if(c) {
          total++;
          if(c===rgba[(y+j)*256+x+(flip?47-k:k)]) found++;
        }
      }
      if(total && found/total>score) {score=found/total;best=i;}
    }
    if(best>=0) match(art,rgba,'frame-'+String(45*model+best).padStart(3,'0'),frames[best],x,y,paint,flip);
  }
  return (r,rgba,turn=0)=>{
    const mode=r[0x355], slot=r[0x33c]&1;
    const player=turn || (r[0xbff]===1 && r[0x33b] ? 1 : slot);
    // Both selectors install the same NMI. $81:A562 clears this word
    // before loading Select Hero and $81:A672 sets it before Select Planet.
    const selectingPlanet=mode===24 && word(r,0x2d4)===1;
    const hero=mode===24 ? r[0x13b8]+(selectingPlanet?7:0) : r[0x29c+slot];
    const model=mode===4 ? r[0xdf5] : mode===6 ? r[0xdf2+r[0x2c8]] : r[0x2a0+slot];
    const paint=mode===4 ? r[0xe30] : mode===6 ? r[0xe2d] : r[0x2a2+slot];
    const art=[];
    const portrait=(id,p)=>visible(art,rgba,id,undefined,r[p],r[p+1]);
    let background;
    switch(mode) {
      case 12:
        // The menu uses the title mode and clears the illustrated
        // backdrop. OAM entries 18–35 select either numerals or labels.
        if(r[0x1501]===0x55 && r[0x14fe]) background='scene-7b';
        if(!r[0x1501]) {
          sprites??=menuSprites(rom);
          for(const {id,ref,x,y} of sprites.labels) match(art,rgba,id,ref,x,y);
        }
        break;
      case 24:
        background=selectingPlanet?'scene-33':'scene-32';
        // The cursor can change seven frames before the portrait upload.
        // Retain the previous art only while the visible pixels still match.
        if(portrait(hero,0x13fe)) displayedHero=hero;
        else if(displayedHero!==undefined && displayedHero!==hero) portrait(displayedHero,0x13fe);
        break;
      case 22: background='scene-63'; break; // Options, $81:B71C
      case 8: background='scene-64'; break;  // Password, $81:BA54
      case 6:
        background='scene-1a';
        sprites??=menuSprites(rom);
        match(art,rgba,'tiles-1c',sprites.merchant,r[0x1422],r[0x1423]);
        for(let i=0;i<3;i++) dealer(r,rgba,art,i);
        break;
      case 10:
        background='scene-3b';
        portrait(hero,0x1402);
        // A human can displace the planet boss. Check the native picture
        // for the replacement instead of recreating the roster selection.
        if(!portrait(7+r[0x299],0x13fe))
          for(let i=0;i<drivers.length;i++) if((i<7||i>=15)&&portrait(i,0x13fe)) break;
        break;
      case 4:
        if(model<5) {
          background='scene-'+(0x2b+model).toString(16);
          visible(art,rgba,model,paint,16,88);
          sprites??=menuSprites(rom);
          for(let i=14;i<=20;i++) {
            const p=0x13fa+4*i;
            const part=sprites.parts.get((r[p+3]&15)*256+r[p+2]);
            if(part) match(art,rgba,part.id,part.ref,r[p],r[p+1]);
          }
        }
        break;
      case 18:
        background='scene-84';
        for(let i=0;i<4;i++) {
          const rank=r[0xc39+i];
          if(rank<3) portrait(voices.indexOf(r[0x20c+i]),0x13fa+4*rank);
        }
        break;
    }
    return {mode,player,hero,model,paint,planet:r[0x299],background,scrollX:0,scrollY:0,art};
  };
}
