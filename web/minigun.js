// Same 16x16 Vulcan emblem as the native shop and dashboard.
const colors = [0x00000000, 0xff211324, 0xff422332, 0xff795a56, 0xff196ff7, 0xff9e9690, 0xffded8d1, 0xffecfbff];
const rows = [
  '................',
  '................',
  '....1121........',
  '...156651.......',
  '..1577762111111.',
  '.145455667777761',
  '1532343213333351',
  '1621234566666761',
  '1532343213333351',
  '.145455666777761',
  '..1566652111111.',
  '...122321.......',
  '...143231.......',
  '...13211........',
  '....11..........',
  '................'
];
export const minigunIcon = {
  width: 16, height: 16,
  pixels: Uint32Array.from(rows.join(''), value => colors[Number(value) || 0])
};
