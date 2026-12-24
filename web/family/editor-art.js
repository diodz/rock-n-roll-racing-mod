import {decodePicture, decodeShowroom, menuSprites} from '../showroom.js';
import {hatchbackPicture,pose} from '../coachwork.js';
import {minigunIcon} from '../minigun.js';
import {dynamiteIcon} from '../dynamite.js';
import {hookIcon} from '../hook.js';
import {rallyModel,minigun,dynamite,grapplingHook,gearNames} from '../motorsport.js';

const extraGear = {[minigun]:minigunIcon, [dynamite]:dynamiteIcon, [grapplingHook]:hookIcon};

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
