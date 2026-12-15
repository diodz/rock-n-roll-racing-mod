// Pre-Wasm reference for menu-pixels.test.mjs. Never ship this to clients.
// The count screen supplies the title, the blinking skull, both original
// numerals and the gold PLAYER lettering. Only 3 and 4 need new outlines.
const width = 256;
const rowHeight = 28;
const rowTop = i => 96 + 31*i;

// Trace the face of a hollow numeral, then extend its right edges by six
// pixels. The stored values are shade indices, so the game's fades still work.
function numeral(points) {
  const face = new Uint8Array(32*rowHeight);
  for (let y=0; y<rowHeight; y++) {
    for (let i=0, j=points.length-2; i<points.length; j=i, i+=2) {
      const x1=points[i], y1=points[i+1], x2=points[j], y2=points[j+1];
      if ((y1>y)===(y2>y)) continue;
      const edge = Math.round(x1 + (x2-x1)*(y+0.5-y1)/(y2-y1));
      for (let x=0; x<edge; x++) face[32*y+x] ^= 1;
    }
  }
  const shades = new Uint8Array(face.length);
  for (let i=0; i<face.length; i++) {
    if (!face[i]) continue;
    const y=i>>5;
    const edge = !face[i-1] || !face[i+1] || !face[i-32] || !face[i+32];
    shades[i] = edge ? 8 : 0;
    if (!face[i+1]) shades.fill(Math.max(2,13-(y>>1)), i+1, i+7);
  }
  return shades;
}
const digits = [
  numeral([0,5, 6,0, 19,0, 24,4, 24,10, 20,13, 26,17, 26,23, 20,28,
    5,28, 0,23, 4,18, 9,22, 16,22, 18,20, 18,18, 15,16, 8,16, 8,11,
    15,11, 17,9, 17,7, 15,5, 9,5, 5,9]),
  numeral([0,15, 13,0, 22,0, 22,15, 26,15, 26,21, 22,21, 22,24, 25,28,
    11,28, 14,24, 14,21, 0,21, 0,15, 8,15, 14,15, 14,8, 8,15]),
];

export function drawPlayerCount(rgba, selected, locked) {
  // Read the stock rows before replacing them. The cursor can be on either
  // row or completely hidden during its normal blink cycle.
  const source = rgba.slice(112*width,184*width);
  const ink = source[0];
  const skull = source[7*width+48] !== ink ? 0 : 40;
  const gold = [ink, ink, source[31*width+95], source[29*width+95],
    source[27*width+93], source[11*width+109], source[14*width+109],
    source[25*width+101], source[22*width+101], source[18*width+101],
    source[15*width+101], source[13*width+101], source[11*width+101],
    source[9*width+101]];
  rgba.fill(ink,96*width);
  for (let i=0; i<4; i++) {
    const active = selected===i+1;
    for (let y=0; y<rowHeight; y++) {
      const dst = (rowTop(i)+y)*width;
      const text = (y+2)*width;
      rgba.set(source.subarray(text+96,text+224),dst+96);
      if (active) {
        const cursor = text+skull*width;
        rgba.set(source.subarray(cursor+32,cursor+64),dst+32);
      }
      if (i<2) {
        // Merge adjacent scanlines when reducing 32 to 28 pixels so even
        // single-pixel details of the original outlines survive.
        const a = 64+(40*i+Math.floor(y*32/rowHeight))*width;
        const b = 64+(40*i+Math.floor(((y+1)*32-1)/rowHeight))*width;
        for (let x=0; x<32; x++) rgba[dst+64+x] = Math.max(source[a+x],source[b+x]);
      } else {
        for (let x=0; x<32; x++) rgba[dst+64+x] = gold[digits[i-2][32*y+x]];
      }
      // Keep the selection visible when the skull blinks off. Other rows
      // retain 75% brightness, dropping to 50% while invites lock the count.
      if (!active) {
        for (let p=dst+64; p<dst+224; p++) {
          const c = rgba[p];
          rgba[p] = c - (locked ? (c&0xfefefe)>>>1 : (c&0xfcfcfc)>>>2);
        }
      }
    }
  }
}
