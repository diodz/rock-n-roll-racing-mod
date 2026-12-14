// Reference implementation for parity and asset extraction only.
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
const pickups = {0x3fa:'MONEY POWERUP', 0x3fc:'CHARGE POWERUP', 0x3fe:'ARMOR POWERUP'};

function notice(ram, vram, car, tile, x, pickup) {
  // A new pickup takes precedence even if the native line is still busy.
  // This also covers refills and the two drivers without a native line.
  if (pickups[pickup]) return label(tile, x, 32, pickups[pickup]);
  // $81:DE31 writes 14 BG3 cells on row 4 or 18. Preserve the actual
  // glyphs for bonuses, last lap, charge warnings and restored saves.
  if (car >= 2 || !ram[0x13c2+2*car]) return;
  const start = 0x7800 + 2*(32*(4+14*car)+11);
  for (let i=0; i<14; i++) {
    const p = start+2*i, cell = vram[p] | (vram[p+1]<<8);
    if (cell & 0x3ff) tile(x+8*i, 32, cell);
  }
}

export function drawRaceHud(ram, vram, car, tile, sprite, seats, x, y, full=false, width=256, view, maxHp, pickup) {
  // The map stays on the left, equipment stays centered, lap and health
  // indicators stay on the right. No horizontal stretching of HUD text.
  const extra=width-256;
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
  const player = seats===1 && ram[0x33b] ? 1 : car;
  const name = car < seats ? 'P'+(player+1) : 'CPU';
  const grid = car < seats && ram[0xbef];
  if (full || !grid) label(tile, 8, 76, name);
  if (grid) label(tile, x+16, y-ram[0xa45+car]-5, name);

  // The original game prepares display counts for the first two drivers
  // only. Read each extra driver's equipment directly as at $80:C87D.
  const left = ram[0xe33+car], middle = ram[0xe3b+car], right = ram[0xe37+car];
  const amount = ram[0xe91+car+4*right];
  const l=ram[0xe91+car+4*left], m=ram[0xea9+car+4*middle], r=right===2 ? (amount+1)>>1 : amount;
  equipment(tile, 88+extra/2, left, l);
  equipment(tile, 120+extra/2, middle+6, m);
  equipment(tile, 152+extra/2, right, r);
  if (car < seats) notice(ram, vram, car, tile, 88+extra/2, pickup);

  const laps = ram[0xef1+car], order = ram[0xefd+car];
  if(view) view.hud={laps,place:order,hp:ram[0xedf+car],maxHp:maxHp??6+2*ram[0xdfe+car],
    charges:[l,m,r],equipment:[left,middle+6,right],seats,grid:!!grid,player};
  if (!laps && order < 4) {
    label(tile, 192+extra, 8, 'FINISH');
    label(tile, 204+extra, 16, places[order]);
    return;
  }
  label(tile, 192+extra, 8, 'LAPS');
  tile(232+extra, 8, 0x2010 + laps);
  const health = ram[0xedf+car];
  const heart = health >= 5 ? 0x2450 : 0x2c50;
  for (let i=0; i<6; i++) {
    tile(192+extra+8*i, 16, heart + Math.max(0, Math.min(2, health-2*i)));
  }
}
