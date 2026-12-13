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
function palette(bytes) {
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
function picture(tiles, map, colors) {
  const width = map ? 224 : 64, height = map ? 120 : 64;
  const planes = map ? 8 : 4;
  const canvas = typeof OffscreenCanvas === 'function'
    ? new OffscreenCanvas(width,height) : document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(width,height);
  let left=width, top=height, right=-1, bottom=-1;
  for (let y=0; y<height; y++) {
    for (let x=0; x<width; x++) {
      // The garage's shared background occupies $A3 tiles. Only the
      // vehicle tiles in columns 2–29, rows 11–25 belong to the model.
      const tile = map
        ? word(map,2*((11+(y>>3))*32+2+(x>>3))) - 0xa3
        : (y>>3)*8+(x>>3);
      if (tile<0) continue;
      const address = tile*8*planes + (y&7)*2;
      let index = 0;
      for (let p=0; p<planes; p++) {
        const bits = tiles[address+(p>>1)*16+(p&1)];
        index |= ((bits>>(7-(x&7)))&1)<<p;
      }
      if (!index) continue;
      const pixel = (y*width+x)*4;
      const rgb = colors[index];
      image.data[pixel] = rgb[0];
      image.data[pixel+1] = rgb[1];
      image.data[pixel+2] = rgb[2];
      image.data[pixel+3] = 255;
      left=Math.min(left,x);
      right=Math.max(right,x);
      top=Math.min(top,y);
      bottom=Math.max(bottom,y);
    }
  }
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
export function decodeShowroom(bytes,override) {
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
