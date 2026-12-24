import {hatchbackPicture,hatchbackPose} from './coachwork.js';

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

// Five light-to-dark shades, in the native palette's 5-bit channels.
// White has no source table. Never read the data after the purple ramp.
const whitePaint=[[31,31,31],[29,30,31],[25,26,28],[18,19,21],[11,12,14]];
// Large garage sprites need stronger separation between orange and yellow,
// and between silver and black. Keep these in sync with rnr_paint.h.
const garagePaint={
  6:[[31,24,15],[31,15,4],[31,10,0],[23,5,0],[13,2,0]],
  7:[[31,31,31],[26,27,30],[19,21,24],[12,14,17],[6,7,10]],
  8:[[26,16,31],[21,9,26],[16,5,21],[11,2,15],[6,0,8]],
  9:whitePaint
};
function raceColor(rom,id,k) {
  if(garagePaint[id] && k>=1 && k<=5)return garagePaint[id][k-1].map(expand);
  return color(rom,0x590d+32*(id===9||id>=6&&k>=6?0:id)+2*k);
}
// Match the dealer's 4bpp paint and metal indices. Keep index zero clear
// in the RGBA race view as well as the indexed menu sheet.
export function dealerPalettes(rom) {
  return Array.from({length:10},(_,id)=>Uint32Array.from({length:16},(_,k)=>{
    if(!k)return 0;
    const [r,g,b]=raceColor(rom,id,k);
    return 0xff000000 | b<<16 | g<<8 | r;
  }));
}
function carPalettes(rom) {
  const common = palette(unpack(rom, 0x21)).slice(0,32);
  const paints = palette(unpack(rom, 0x25));
  return Array.from({length:10}, (_,id) => {
    const colors = common.slice();
    // The garage ($81:953F) supplies full paint ramps for five colors.
    const offset = id<6 ? rom[0x9570+id] : 255;
    if (offset!==255) {
      for (let i=0; i<16; i++) colors[16+i] = paints[offset/2+i];
    } else {
      // Interpolate five paint shades while preserving the metal highlights.
      const shades = garagePaint[id]?.slice() ??
        Array.from({length:5}, (_,i) => raceColor(rom,id,i+1).map(c=>c>>3));
      shades.push([0,0,0]);
      for (let i=0; i<14; i++) {
        const k = Math.floor(i*5/14), s = i*5%14;
        colors[16+i] = shades[k].map((c,j) => expand(Math.floor((c*(14-s)+shades[k+1][j]*s+7)/14)));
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
  return framed(decodePicture(tiles,map,colors));
}
function framed({pixels,left,top,right,bottom,width,height}) {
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
  for(const {face,hd} of custom)drivers.push({tiles:face.subarray(0,2048),colors:palette(face.subarray(2048)),hd,face});
  const models = Array.from({length:5}, (_,i) => ({
    tiles:unpack(bytes,0x26+i), map:unpack(bytes,0x2b+i), images:[]
  }));
  return {drivers,models,paints:carPalettes(bytes),dealer:dealerPalettes(bytes)};
}

export function createShowroom({drivers,models,paints,dealer}) {
  // The laptop can draw a native pit and an HD pit for each extra seat.
  // Keep only the current two high-resolution paints at one scale.
  const hatch={images:[]},portraits=new Map();
  let lastScale;
  return {
    bodywork(model,paint=4){
      return {model,heading:-1,pitch:0,paint,colors:(dealer[paint]??dealer[4]).slice(1,6)};
    },
    hero(ctx,index,x,y,w,h) {
      const hero = drivers[index];
      hero.image ??= picture(hero.tiles,null,hero.colors);
      draw(ctx,hero.image,x,y,w,h);
    },
    car(ctx,index,x,y,w,h,paint=4,scale=1) {
      const car = index===5?hatch:models[index];
      if (!Number.isInteger(paint) || !paints[paint]) paint=4;
      if(index===5 && scale>1){
        if(scale!==lastScale){portraits.clear();lastScale=scale;}
        if(!portraits.has(paint)){
          if(portraits.size===2)portraits.delete(portraits.keys().next().value);
          portraits.set(paint,framed(hatchbackPicture(dealer,paint,scale)));
        }
        return draw(ctx,portraits.get(paint),x,y,w,h);
      }
      car.images[paint] ??= index===5?framed(hatchbackPicture(dealer,paint)):picture(car.tiles,car.map,paints[paint]);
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

// The UI paints the tour bar and fourth-place prize *after* native pixels
// were matched. Leave those rectangles clear, even as a face slides past.
export function maskResultLabels(art,standings,prize,family) {
  function cut({x,y,width,height,mask},left,top,right,bottom) {
    const start=Math.max(0,left-x),end=Math.min(width,right-x);
    if(start>=end)return;
    for(let j=Math.max(0,top-y);j<Math.min(height,bottom-y);j++)
      mask.fill(0,j*width+start,j*width+end);
  }
  for(const item of art){
    if(standings)cut(item,0,0,256,15);
    if(prize){
      if(family)cut(item,60,210,196,224);
      else cut(item,64,211,192,224);
    }
  }
}

// Identify only native compositions we can verify. The player banners,
// fading palettes and moving part icons are already in the finished frame.
// Text can include custom driver names, equipment, money, codes and error
// messages. Read only exact foreground masks from the displayed menu. A
// cursor, an unknown glyph or a fade must never be guessed from game state.
const labelsByMode={
  4:[[104,16,240,72]],6:[[104,16,240,72]],
  8:[[32,16,224,80],[64,112,192,168]],
  10:[[88,8,168,136],[24,200,168,208]],
  22:[[96,24,168,104],[32,152,224,192]],
  24:[[88,112,248,184]]
};
function alphabet(font){
  const lookup=new Map();
  for(let n=1;n<64;n++){
    let key='';
    for(let j=16*n;j<16*n+16;j+=2)key+=String.fromCharCode(font[j]&~font[j+1]);
    lookup.set(key,String.fromCharCode(32+n));
  }
  return lookup;
}
function readLabels(pixels,areas,lookup){
  const rows=[];
  for(const [left,top,right,bottom] of areas)for(let y=top;y<bottom;y+=8){
    let run;
    for(let x=left;x<right;x+=8){
      let key='',seen=false;
      for(let j=0;j<8;j++){
        let ink=0;
        const p=(y+j)*256+x;
        for(let i=0;i<8;i++)if(pixels[p+i]===0xffffffff)ink|=128>>i;
        if(ink)seen=true;
        key+=String.fromCharCode(ink);
      }
      const ch=seen&&lookup.get(key);
      if(!ch){run=null;continue;}
      if(!run){run={x,y,text:''};rows.push(run);}
      run.text+=ch;
    }
  }
  return rows;
}

// A packed replacement may touch only pixels still owned by its source.
export function createMenuScenes({drivers,models,paints,dealer:ramps},rom) {
  const cache=new Map();
  const showroomFrames=new Map();
  let displayedHero;
  let previousFaces=[];
  let sprites;
  let reference,revision=0;
  const alphabets=new Map();
  let lastText;
  function visible(art,rgba,id,paint,x,y) {
    if(x<0 || y<0 || x>=256 || y>=224) return false;
    const src=paint==null?drivers[id]:models[id];
    if(!src || paint!=null && !paints[paint]) return false;
    const key=paint==null?'hero-'+id:'car-'+id;
    const ref=key+'/'+paint;
    if(!cache.has(ref)) cache.set(ref,decodePicture(src.tiles,src.map,src.colors??paints[paint]));
    return match(art,rgba,key,cache.get(ref),x,y,paint);
  }
  function match(art,rgba,id,{pixels,width,height},x,y,paint,flip=false,light) {
    if(x>=256 || y>=224 || x<=-width || y<=-height) return false;
    const mask=new Uint8Array(pixels.length);
    let total=0, found=0, lit=0, first=0, varied=false;
    for(let j=Math.max(0,-y);j<height && y+j<224;j++) {
      for(let i=Math.max(0,-x);i<width && x+i<256;i++) {
        const at=j*width+i, src=flip ? j*width+width-1-i : at;
        if(!pixels[src]) continue;
        total++;
        if(pixels[src]===rgba[(y+j)*256+x+i]) {
          mask[at]=1;
          found++;
          if(light && pixels[src]!==0xff000000) {
            lit++;
            if(!first) first=pixels[src];
            else if(pixels[src]!==first) varied=true;
          }
        }
      }
    }
    // An obscured face can still be identified from a large patch
    // of matching colors. Black alone is never evidence during a fade.
    if(!found || (light && !lit))return false;
    if(found<total*.75 && !(varied && lit>=128 && found>=total*.5)) return false;
    const item={id,x,y,width,height,paint,mask,flip};
    if(light && light<15)item.brightness=light/15;
    art.push(item);
    return true;
  }
  // Native fades scale each 5-bit channel before expanding it to 8 bits.
  // Reuse one dimmed reference per driver rather than storing all 15 steps.
  function faceAt(id,level) {
    if(!cache.has(id)){
      const {tiles,colors}=drivers[id];
      cache.set(id,decodePicture(tiles,null,colors));
    }
    return dimmed(cache.get(id),level);
  }
  function dimmed(face,level){
    if(level===15)return face;
    const dim=face.dim??={width:face.width,height:face.height,pixels:new Uint32Array(face.pixels.length)};
    if(dim.level!==level){
      const shade=c=>expand(Math.floor(((c>>3)&31)*level/15));
      for(let i=0;i<face.pixels.length;i++){
        const c=face.pixels[i];
        if(c)dim.pixels[i]=0xff000000|shade(c)|shade(c>>8)<<8|shade(c>>16)<<16;
      }
      dim.level=level;
    }
    return dim;
  }
  // Use the completed screen as a stencil. The crane, parts sockets and
  // banners can cover the car even when its pose and paint have not changed.
  function rocket(art,rgba,{x,y,heading,pitch,paint,flip},level){
    if(!ramps?.[paint] || !level)return;
    const id='rocket-'+heading, key=id+'/'+paint;
    if(!cache.has(key))cache.set(key,heading===-1 ? hatchbackPicture(ramps,paint) :
      {pixels:hatchbackPose(ramps,paint,heading),width:48,height:48});
    const ref=cache.get(key);
    const at=b=>match(art,rgba,id,dimmed(ref,b),x,y,paint,flip,b);
    if(at(level) || (level<15 && at(level+1))){
      const item=art.at(-1);
      // Match the flipped native mask, then draw the final orientation
      // directly so the number on the door never appears backwards.
      item.hatch={heading:flip?(16-heading)&31:heading,pitch,paint,colors:ramps[paint]};
    }
  }
  // The dealer ($81:8D2C) centers each rotating 48px model in a 64px
  // object. Live rotation and the upload do not always advance together.
  // Match the completed frame instead of predicting it from a timer.
  function dealer(r,rgba,art,slot) {
    const model=r.models[slot], paint=r.paints[slot];
    if(model>=5 || paint>=10) return;
    const p=(2+slot)*4,x=r.sprites[p]+8,y=r.sprites[p+1]+8,flip=!!(r.sprites[p+3]&64);
    if(x>208 || y>176) return;
    const key=model*10+paint;
    if(!showroomFrames.has(key)) {
      const colors=Array.from({length:16},(_,k)=>raceColor(rom,paint,k));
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
  return (r,rgba)=>{
    const {mode,player,hero,model,paint,planet,sprites:objects}=r;
    const art=[];
    const faces=[];
    function face(id,x,y,flip) {
      if(!drivers[id])return false;
      // The brightness register in work RAM can lead the displayed image
      // by one step during fade-out. Verify both against the finished pixels.
      const level=r.brightness;
      const at=b=>match(art,rgba,'hero-'+id,faceAt(id,b),x,y,undefined,flip,b);
      if(!(level && at(level)) && !(level<15 && at(level+1)))return false;
      faces.push({id,x,y,flip});
      return true;
    }
    function portrait(id,slot,rank){
      const p=slot*4,x=objects[p],y=objects[p+1];
      if(id<15 && rank===undefined)return visible(art,rgba,id,undefined,x,y);
      const flip=!!(objects[p+3]&64);
      if(rank===undefined)return face(id,x,y,flip);
      // Podium motion runs one 8-pixel step ahead of the rendered sprite.
      // Second place enters from the left with a wrapped negative X.
      // First and third run from 249 to 17 and then snap to 8.
      const left=rank===1, next=left && x>=192 ? x-256 : x;
      const moving=left?next-8:next===8?17:next+8;
      const at=pos=>face(id,pos,y,flip);
      return next===(left?184:8) ? at(next)||at(moving) : at(moving)||at(next);
    }
    let background;
    switch(mode) {
      case 0:
        // The game resets its mode (and sometimes the sprite table) while
        // the departing picture is still visible. Never reuse an old mask.
        for(const {id,x,y,flip} of previousFaces)face(id,x,y,flip);
        break;
      case 12:
        // The menu uses the title mode and clears the illustrated
        // backdrop. OAM entries 18–35 select either numerals or labels.
        if(r.title) background='scene-7b';
        if(r.labels) {
          sprites??=menuSprites(rom);
          for(const {id,ref,x,y} of sprites.labels) match(art,rgba,id,ref,x,y);
        }
        break;
      case 24:
        background=r.selector===1?'scene-33':'scene-32';
        // The cursor can change seven frames before the portrait upload.
        // Retain the previous art only while the visible pixels still match.
        if(portrait(hero,1)) displayedHero=hero;
        else if(displayedHero!==undefined && displayedHero!==hero) portrait(displayedHero,1);
        break;
      case 22: background='scene-63'; break; // Options, $81:B71C
      case 8: background='scene-64'; break;  // Password, $81:BA54
      case 6:
        background='scene-1a';
        sprites??=menuSprites(rom);
        match(art,rgba,'tiles-1c',sprites.merchant,objects[40],objects[41]);
        if(!r.bodywork)for(let i=0;i<3;i++) dealer(r,rgba,art,i);
        break;
      case 10:
        background='scene-3b';
        portrait(hero,2);
        // In Versus the other portrait can be any driver, in either
        // orientation. Career replacements still use the visible match.
        if(r.drivers?.[1]>=0) face(r.drivers[1],objects[4],objects[5],!!(objects[7]&64));
        else if(!portrait(7+planet,1))
          for(let i=0;i<drivers.length;i++) if((i<7||i>=15)&&portrait(i,1)) break;
        break;
      case 4:
        if(model<5) {
          background='scene-'+(0x2b+model).toString(16);
          if(!r.bodywork)visible(art,rgba,model,paint,16,88);
        }
        if(model<=5) {
          sprites??=menuSprites(rom);
          for(let i=14;i<=20;i++) {
            const p=4*i;
            if(objects[p+2]>=0xfd) continue; // Native hook, Dynamite and Vulcan icons.
            const part=sprites.parts.get((objects[p+3]&15)*256+objects[p+2]);
            if(part) match(art,rgba,part.id,part.ref,objects[p],objects[p+1]);
          }
        }
        break;
      case 18:
        background='scene-84';
        for(let i=0;i<4;i++) {
          const rank=r.ranks[i];
          if(rank<3) portrait(r.drivers[i],rank,rank);
        }
        break;
      case 34:
        // The Hall of Heroes loads the winner in the first sprite slot.
        if(planet===6 && r.winner>=15)portrait(r.winner,0);
        break;
    }
    for(const {model,x,y,heading,pitch,paint,flags,pose,colors,width,height,under} of r.bodywork??[]){
      const parts=heading<0;
      const id=parts?'car-'+model:'frame-'+String(model*45+pose).padStart(3,'0');
      art.push({id,x,y,width,height,paint,flip:!!(flags&1),brightness:(flags>>1)/15,
        mask:Uint8Array.from(under,c=>c?1:0),under,
        bodywork:{model,heading,pitch,paint,colors:parts?ramps[paint].slice(1,6):colors}});
    }
    for(const draw of r.hatches??[])if(draw.car<0)rocket(art,rgba,draw,r.brightness);
    previousFaces=faces;
    const scene={mode,player,hero,model,paint,planet,background,scrollX:0,scrollY:0,art};
    if(labelsByMode[mode] || mode===12 && !r.title){
      scene.brightness=r.brightness;
      scene.selector=r.selector;
      if(mode===12 && !r.labels && r.brightness===15){
        // The fixed pair and expanded count screens use different row
        // origins. Hidden drivers can reduce the number of legal seats.
        scene.pair=rgba[121*256+101]===0xff00e7ef;
        const y=scene.pair?121:103,step=scene.pair?40:31;
        let rows=0;
        while(rows<(scene.pair?2:4) && (rgba[(y+step*rows)*256+101]&0xffffff))rows++;
        if(rows)scene.rowLimit=rows;
      }
      if([4,6,10].includes(mode))scene.sprites=objects?.slice(0,84);
      // Never retain a view of the worker's recycled framebuffer. Ignore
      // globe animation above the driver panel when caching its trim.
      const start=mode===24?104*256:0;
      if(!reference || reference.length!==rgba.length)reference=new Uint32Array(rgba.length);
      for(let k=start;k<rgba.length;k++)if(reference[k]!==rgba[k]){
        reference.set(rgba.subarray(start),start);
        revision++;
        break;
      }
      scene.revision=revision;
      if(labelsByMode[mode] && r.brightness===15 && rom?.length===0x100000){
        const bank=mode===24?0x30:0x31;
        if(!alphabets.has(bank))alphabets.set(bank,alphabet(unpack(rom,bank)));
        if(lastText?.revision!==revision || lastText.mode!==mode)
          lastText={mode,revision,rows:readLabels(rgba,labelsByMode[mode],alphabets.get(bank))};
        scene.rows=lastText.rows;
        // The decorative cars on these pages are static sprites. Use
        // the same paint ramps and poses as the spinning garage displays.
        if(mode===8 || mode===22)scene.displays=(mode===8?
          [[0,0,0,115],[3,5,192,115]]:
          [[0,0,8,9],[1,4,8,75],[3,5,192,9],[4,3,192,75]]
        ).map(([model,paint,x,y])=>({x,y,model,paint,heading:x<128?28:20,pitch:0,
          colors:ramps[paint].slice(1,6)}));
      }
    }
    return scene;
  };
}

// Select Hero uses a rotating globe and a 16-colour ramp. Custom heroes
// share Olaf's ramp in the core. Replace only those pixels in the display
// copy, so snapshots, career hashes and replay keep their native contents.
export function createHomeGlobes(drivers) {
  if(!drivers.length)return null;
  const scenes=new Map(), shades=new Map();
  let displayed;
  return (r,rgba)=>{
    if(r.mode!==24 || r.selector!==0){
      displayed=undefined;
      return;
    }
    // $81:AB1E slides the old globe offscreen (1/4), waits (2/5),
    // then slides in the new one (3/6). The cursor leads the picture.
    const phase=r.globePhase;
    if(phase===0 || phase===3 || phase===6)displayed=r.hero;
    const home=drivers[displayed-15]?.planet;
    if(!home || phase===2 || phase===5 || !r.paletteReady)return;
    // The left frame rivet fades with the same brightness as the globe.
    const red=rgba[105*256]&255;
    if(!red)return;
    const light=Math.ceil((red>>3)*15/18);
    if(light>15)return;
    const shade=(c,n)=>expand(Math.floor(((c>>n)&31)*light/15));
    const rgb=c=>(0xff000000|shade(c,10)<<16|shade(c,5)<<8|shade(c,0))>>>0;
    const scenic=home==='CALIFORNIA'||home==='CARIBBEAN';
    if(scenic && !scenes.has(home))scenes.set(home,coastalGlobe(home));
    const art=scenes.get(home);
    shades.clear();
    for(let i=2;i<16;i++){
      const src=rgb(word(r.globe,2*i));
      if(src!==0xff000000)shades.set(src,art?i:rgb(word(r.earth,2*i)));
    }
    const left=r.globeLeft;
    const start=Math.max(14,left-4),end=Math.min(240,left+100);
    for(let y=7;y<104;y++)for(let x=start;x<end;x++){
      const p=y*256+x, value=shades.get(rgba[p]);
      if(value===undefined)continue; // stars, lettering and black space
      if(!art){rgba[p]=value;continue;}
      const u=Math.max(0,Math.min(95,x-left)),v=Math.max(0,y-8);
      const c=art[(v*96+u)*16+value];
      rgba[p]=light===15?c:rgb((c>>3&31)|(c>>6&992)|(c>>9&31744));
    }
  };
}

// Two miniature landscapes on a 96 px grid. Bake the rim light and all
// 14 native surface shades once per destination. The original scrolling
// texture moves through the sky and the sea underneath the landmarks.
function coastalGlobe(home) {
  const west=home==='CALIFORNIA';
  const surface=new Uint32Array(96*96);
  const dot=(x,y,c)=>{if(x>=0&&x<96&&y>=0&&y<96)surface[96*y+x]=c;};
  function box(x,y,w,h,c) {
    for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)dot(i,j,c);
  }
  function line(x,y,X,Y,c) {
    const steps=Math.max(1,Math.abs(X-x),Math.abs(Y-y));
    for(let i=0;i<=steps;i++)dot(Math.round(x+(X-x)*i/steps),Math.round(y+(Y-y)*i/steps),c);
  }
  function oval(x,y,w,h,c) {
    for(let j=-h;j<=h;j++){
      const r=Math.round(w*Math.sqrt(1-j*j/(h*h)));
      box(x-r,y+j,2*r+1,1,c);
    }
  }
  const bands=west?
    [[0,0x34215e],[11,0x773979],[20,0xd64d7a],[28,0xff755f],[38,0xffab52],[46,0xffdf79],
     [53,0xb84e83],[57,0x694297],[67,0x343c85],[76,0x172b66],[85,0x111747]]:
    [[0,0x123677],[10,0x145baa],[21,0x008bce],[33,0x18c1e2],[44,0x80ecf0],[50,0xffefaf],
     [52,0x1468ae],[55,0x008fcc],[60,0x06c5cc],[68,0x23ded3],[75,0x00a6bd],[84,0x005794]];
  for(const [y,c] of bands)surface.fill(c,96*y);
  const sun=west?56:61;
  oval(sun,west?36:30,west?15:10,west?15:10,0xffcf52);
  oval(sun,west?36:30,west?13:8,west?13:8,0xfffba0);
  if(west){
    for(const y of [39,43,47,50])box(42,y,28,1,0xff9a46);
    for(const [x,y,w] of [[5,30,32],[22,29,18],[62,22,17],[67,21,18],[57,32,21],[71,31,16]])
      box(x,y,w,1,0xffad76);
  }else{
    for(const [x,y] of [[12,31],[42,39],[76,27],[79,44]]){
      oval(x,y,11,2,0xc2ffff);oval(x+1,y-2,5,3,0xffffee);
      box(x-14,y+1,28,2,0x84e8fc);
    }
  }
  // Sun path and broken wave crests.
  for(let i=0;i<95;i++){
    const y=54+(i*13)%41, x=(i*37+y*17)%96;
    box(x,y,2+(i%6),1,Math.abs(x-sun)<9?
      (west?0xffae51:0xd2ffff):(west?0x7861b5:0x47eee3));
  }
  for(let i=0;i<12;i++)box(sun-8+(i*7)%11,54+i*2,10-i%5,1,west?0xffda61:0xfaffd9);
  function palm(x,y,lean,size) {
    const green=west?0x201537:0x064139;
    for(let i=0;i<size;i++){
      const k=x+Math.round(lean*(i/size)**2);
      box(k-2,y-i,i<size/2?5:3,1,west?0x1e1532:0x642d36);
      if(!west)dot(k-1,y-i,i%4?0xd87935:0xffb648);
    }
    x+=lean;y-=size;
    for(const [w,h] of [[-15,-1],[-10,10],[3,9],[15,4],[14,-5],[6,-8],[-8,-8]]){
      for(let i=0;i<=10;i++){
        const a=x+Math.round(w*i/10),b=y+Math.round(h*i/10-5*Math.sin(i*Math.PI/10));
        const d=i<8?3:1;
        box(a-1,b,d,d+(i%2)*2,green);
        if(!west)box(a-1,b-1,d,1,i<5?0x20a044:0x99e434);
      }
    }
  }
  if(west){
    // Distant headlands, city and the two terraced bridge towers.
    for(let x=0;x<96;x++){
      const rise=Math.max(0,17-Math.abs(x-8)*0.5,14-Math.abs(x-87)*0.55,6-Math.abs(x-73));
      box(x,53-Math.ceil(rise),1,Math.ceil(rise),0x78406a);
    }
    for(const [x,h] of [[33,6],[37,9],[42,5],[47,7],[51,4],[67,8],[71,10],[76,6]]){
      box(x,53-h,4,h,0x442d63);box(x+1,54-h,1,1,0xffb361);
    }
    const dark=0x381332,red=0xde3229,lit=0xff8350;
    for(let x=0;x<96;x++){
      const y=Math.round(43-22*((x-48)/23)**2);
      const cable=x<25?21+Math.round((25-x)*1.15):x>71?21+Math.round((x-71)*1.15):y;
      if(x%4===0)box(x,cable,1,48-cable,0x802343);
      box(x,cable,1,2,dark);dot(x,cable,red);
    }
    for(const x of [25,71]){
      box(x-6,56,13,4,dark);
      for(const dx of [-4,2]){
        box(x+dx-1,19,5,38,dark);box(x+dx,17,3,39,red);
        box(x+dx,17,1,39,lit);box(x+dx,16,2,1,0xffef9b);
      }
      for(const y of [20,28,37,45]){
        box(x-3,y,7,4,dark);box(x-3,y,7,2,red);box(x-3,y,7,1,lit);
      }
    }
    box(0,48,96,5,dark);box(0,48,96,3,red);box(0,48,96,1,0xffab5b);
    for(let x=1;x<95;x+=6)dot(x,47,0xfff5a9);
    oval(5,72,22,14,0x241736);oval(18,87,24,12,0x151738);
    oval(91,66,15,11,0x201a44);palm(21,79,-7,26);
  }else{
    // Coral reef, sandbar, coconut palms and a lateen sail.
    oval(34,72,30,6,0x9bffea);oval(33,70,28,5,0xfefff0);
    oval(33,69,26,5,0xf69739);oval(34,68,25,4,0xffdf67);
    oval(31,66,19,3,0xfff8a1);
    palm(26,66,-6,21);palm(33,66,8,32);
    for(const [x,y] of [[19,64],[24,65],[30,63],[34,65],[39,65]]){
      oval(x,y,5,3,0x09644a);oval(x,y-1,4,2,0x54bf31);box(x-3,y-2,3,1,0xd5f04d);
    }
    box(72,39,1,24,0x483152);
    for(let i=0;i<18;i++){
      const w=Math.floor(i*0.54);
      box(71-w,41+i,w,1,0xfffcde);box(74,43+i,Math.floor(i*0.4),1,0xff5e46);
    }
    box(73,39,5,2,0xff4938);box(62,61,21,2,0xffed95);
    box(64,63,17,2,0x4b2650);box(67,65,11,1,0x094878);box(63,66,19,1,0xcaffea);
  }
  const baked=new Uint32Array(96*96*16);
  for(let p=0;p<surface.length;p++){
    const x=p%96-47.5,y=Math.floor(p/96)-47.5;
    const z=Math.sqrt(Math.max(0,1-(x*x+y*y)/2304));
    const rim=Math.max(0,1-z*4);
    for(let i=2;i<16;i++){
      const light=0.45+0.51*z-0.003*(x+y)+(i-6)*0.016;
      const channel=(n,edge)=>Math.min(255,Math.round((surface[p]>>n&255)*light+rim*edge));
      baked[p*16+i]=0xff000000|channel(0,90)<<16|channel(8,55)<<8|channel(16,35);
    }
  }
  return baked;
}
