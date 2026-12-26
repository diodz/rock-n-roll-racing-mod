import {decodePicture, decodeShowroom, menuSprites} from '../showroom.js';
import {hatchbackPicture,pose} from '../coachwork.js';
import {minigunIcon} from '../minigun.js';
import {dynamiteIcon} from '../dynamite.js';
import {hookIcon} from '../hook.js';
import {rallyModel,minigun,dynamite,grapplingHook,inferno,gearNames} from '../motorsport.js';

const flameColors = [0x00000000, 0xff24122a, 0xff18288d, 0xff1f31e9, 0xff126cff, 0xff27caff, 0xffc1ffff, 0xff745445, 0xffddac86, 0xffffffff];
const flameRows = [
  '..........3.....',
  '.........43..3..',
  '........453.43..',
  '.....3.4553353..',
  '.....334565543..',
  '....23456665432.',
  '....34566665543.',
  '....2456665543..',
  '....1345654432..',
  '...1813453321...',
  '..198812211.....',
  '.1789981........',
  '17717881........',
  '1817171.........',
  '17111...........',
  '11..............'
];
const flameIcon = {width:16,height:16,pixels:Uint32Array.from(flameRows.join(''),p=>flameColors[Number(p)||0])};
const extraGear = {[inferno]:flameIcon, [minigun]:minigunIcon, [dynamite]:dynamiteIcon, [grapplingHook]:hookIcon};

// Match the laptop editor's showroom colors. The second paint is unavailable
// in the garage, so the paint picker there skips it.
const paints = [0, 3, 4, 5, 0];
const groups = ['Engine', 'Armor', 'Tires', 'Suspension'];
const decoder = new TextDecoder();

function preview({width, height, pixels}) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.setAttribute('aria-hidden', 'true');
  const rgba = new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.byteLength);
  canvas.getContext('2d').putImageData(new ImageData(rgba, width, height), 0, 0);
  return canvas;
}

// The verified game copy stays in this browser. Never request the laptop's
// asset library or include extracted portraits, icons or names in presets.
export function editorArt(gameBytes) {
  const view = new DataView(gameBytes.buffer, gameBytes.byteOffset, gameBytes.byteLength);
  const word = p => view.getUint16(p, true);
  let showroom, parts;
  const garage = () => showroom ??= decodeShowroom(gameBytes);
  function label(group, level) {
    if (group === 'Equipment') return 0x34 + gameBytes[0xaf18 + level] + (level >= 6 ? 6 : 0);
    return word(0x9667 + groups.indexOf(group) * 2) + level;
  }
  return {
    fleet(car,angle=29) {
      return preview({width:144,height:144,pixels:pose(car,angle,3,garage().dealer)});
    },
    car(index, paint=paints[index]) {
      if(index===rallyModel)return preview(hatchbackPicture(garage().dealer,paint));
      const {models, paints:colors} = garage();
      const {tiles, map} = models[index];
      return preview(decodePicture(tiles, map, colors[paint]));
    },
    driver(index) {
      const {tiles, colors} = garage().drivers[index];
      return preview(decodePicture(tiles, null, colors));
    },
    part(group, level) {
      if(group==='Equipment' && extraGear[level])return preview(extraGear[level]);
      parts ??= new Map(Array.from(menuSprites(gameBytes).parts.values(), ({id, ref}) => [id, ref]));
      return preview(parts.get('part-' + label(group, level).toString(16)));
    },
    partName(group, level) {
      if(group==='Equipment' && extraGear[level])return gearNames[level];
      const start = word(0xdfb6 + label(group, level) * 2);
      const name = decoder.decode(gameBytes.subarray(start, gameBytes.indexOf(0, start))).trim();
      return name.split(' ').map(word => /^(VII|VK|BF'S|K\.OS)$/.test(word)
        ? word.replace("'S", '’s') : word[0] + word.slice(1).toLowerCase()).join(' ');
    }
  };
}
