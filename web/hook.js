// Match the 16px cable and steel hook on the dashboard and in the garage.
const colors = [
  0x00000000, 0xff2b1611, 0xff674323, 0xffa77c39, 0xffdcc268,
  0xfffff0b2, 0xffffffff, 0xff1d44b7, 0xff2098ff, 0xff72f2ff
];
const rows = [
  '.......11.......',
  '......1661......',
  '.....156541.....',
  '....15555421....',
  '.1....1531....1.',
  '.16...1531...61.',
  '.1651.1531.1561.',
  '.16421153112451.',
  '..156555555651..',
  '...1234444321...',
  '.....19871......',
  '.....18771......',
  '.....16541......',
  '....151.131.....',
  '..155445431.....',
  '1542111111......'
];
export const hookIcon = {
  width: 16, height: 16,
  pixels: Uint32Array.from(rows.join(''), value => colors[Number(value) || 0])
};
