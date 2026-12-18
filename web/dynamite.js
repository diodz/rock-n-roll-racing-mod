// Original 16px bundle, shared with the native HUD and the lit track marker.
const colors = [0x00000000, 0xff20121e, 0xff280e9f, 0xff2232ef, 0xff777bff, 0xff553347, 0xffaf968c, 0xffefeedc, 0xff1cacff, 0xffc1ffff];
const rows = [
  '.........8..8..8',
  '..........8898..',
  '.......111899988',
  '......16771898..',
  '.....16111..8.8.',
  '..1114841111....',
  '.144134431441...',
  '.1431433214321..',
  '.1431433214321..',
  '.1677667766651..',
  '.1556556555511..',
  '.1431433214321..',
  '.1431433214321..',
  '.1321433213221..',
  '..11133221111...',
  '.....1111.......'
];
export const dynamiteIcon = {
  width: 16, height: 16,
  pixels: Uint32Array.from(rows.join(''), value => colors[Number(value) || 0])
};
