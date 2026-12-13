// The race BG3 font starts at the space character. Its high-priority cells
// sit above the cars, with palette 0 for text and icons.
function label(tile, x, y, text) {
  for (let i=0; i<text.length; i++) {
    if (text[i] !== ' ') tile(x+8*i, y, 0x2000 + text.charCodeAt(i) - 32);
  }
}

function equipment(tile, x, id, count) {
  const cell = 0x2040 + 2*id;
  tile(x, 8, cell);
  tile(x+8, 8, cell+1);
  tile(x, 16, cell+32);
  tile(x+8, 16, cell+33);
  tile(x+16, 16, 0x2010 + count);
}

const places = ['1ST', '2ND', '3RD', '4TH'];

export function drawRaceHud(ram, vram, car, tile, sprite, seats, x, y, full=false) {
  // The first four entries of the top OAM buffer are the live minimap
  // dots. Preserve the game's rotating draw order when drivers overlap.
  for (let p=0x1406; p>=0x13fa; p-=4) {
    if (ram[p+1] < 72) sprite(ram[p], ram[p+1], 16, ram[p+2], ram[p+3]);
  }
  for (let y=1; y<=8; y++) {
    for (let x=1; x<=8; x++) {
      const p = 0x7800 + 2*(32*y+x);
      const cell = vram[p] | (vram[p+1]<<8);
      if (cell & 0x3ff) tile(8*x, 8*y, cell);
    }
  }
  // Keep each full viewport identifiable in a mosaic or a remote stream.
  // On the grid, mark the car as well so the driver can pick it out.
  const name = car < seats ? 'P'+(car+1) : 'CPU';
  const grid = car < seats && ram[0xbef];
  if (full || !grid) label(tile, 8, 76, name);
  if (grid) label(tile, x+16, y-ram[0xa45+car]-5, name);

  // The original game prepares display counts for the first two drivers
  // only. Read each extra driver's equipment directly as at $80:C87D.
  const left = ram[0xe33+car], middle = ram[0xe3b+car], right = ram[0xe37+car];
  const amount = ram[0xe91+car+4*right];
  equipment(tile, 88, left, ram[0xe91+car+4*left]);
  equipment(tile, 120, middle+6, ram[0xea9+car+4*middle]);
  equipment(tile, 152, right, right===2 ? (amount+1)>>1 : amount);

  const laps = ram[0xef1+car], order = ram[0xefd+car];
  if (!laps && order < 4) {
    label(tile, 192, 8, 'FINISH');
    label(tile, 204, 16, places[order]);
    return;
  }
  label(tile, 192, 8, 'LAPS');
  tile(232, 8, 0x2010 + laps);
  const health = ram[0xedf+car];
  const heart = health >= 5 ? 0x2450 : 0x2c50;
  for (let i=0; i<6; i++) {
    tile(192+8*i, 16, heart + Math.max(0, Math.min(2, health-2*i)));
  }
}
