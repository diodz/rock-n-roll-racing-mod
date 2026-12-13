// Hand-placed 48 px surface details. Leave the outer edge transparent so
// flips, adjacent tiles and palette-cycling intensity stay in the game layer.
const water=new Map([
  [445,[[9,11,7],[26,29,6],[30,17,3]]], [446,[[4,12,10],[18,29,8]]],
  [471,[[6,4,9],[15,31,6],[36,36,4]]], [474,[[7,32,10],[28,16,3]]],
  [475,[[6,26,7],[24,32,3]]], [755,[[15,5,14],[22,22,3],[7,34,5]]],
  [756,[[18,14,5],[8,36,6]]], [757,[[26,22,5],[11,28,3]]],
  [758,[[6,14,6],[26,18,6]]], [759,[[35,26,8]]], [760,[[29,23,4]]],
  [761,[[35,5,7],[7,13,4],[24,32,5]]], [762,[[6,24,9],[21,8,4]]],
  [763,[[7,20,10],[33,34,3]]]
]);
export const surfaces=[[13,344,526,567],[401],[...water.keys()],[462],[418],[186,496,499]];
export function surfaceArt(planet,tile){
  if(!surfaces[planet]?.includes(tile))return null;
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=48;
  const c=canvas.getContext('2d');
  function marks(color,rectangles){
    c.fillStyle=color;
    for(const [x,y,w=1,h=1] of rectangles)c.fillRect(x,y,w,h);
  }
  switch(planet){
    case 0:
      if(tile===13){
        // Dark steel plating in the lane.
        marks('#c7758323',[[3,10,6],[11,10,2],[27,31,14],[31,33,4],[13,21,4],[20,20,2]]);
        marks('#29263755',[[6,11,9],[18,22,5],[36,32,7],[31,16,2,2]]);
      }else{
        // Amber chemical pools, in shadow and in the open.
        c.globalAlpha=tile===344 ? .44 : .76;
        marks('#ffbd4429',[[4,19,3],[7,18,7],[16,19,2],[29,36,9],[38,35,3],[22,6,5],[28,7,1]]);
        marks('#49210636',[[9,21,7],[14,20,5],[27,37,7],[23,8,4],[21,9,2]]);
        marks('#ffd66036',[[9,18,2],[34,36,2]]);
      }
      break;
    case 1:
      // Layered violet chips in the dark volcanic rock.
      marks('#341d4c4b',[[5,11,8],[10,12,6],[13,13,5],[17,15,3],[28,35,9],[35,34,4],[9,32,2,2]]);
      marks('#74459229',[[8,10,4],[14,12,2],[30,34,4],[39,18,2]]);
      break;
    case 2:
      for(const [x,y,w] of water.get(tile)){
        marks('#164bb567',[[x-1,y+1,w],[x+2,y+2,Math.max(1,w-3)]]);
        marks('#80d3ff66',[[x,y,Math.max(1,w-3)],[x+w,y-1]]);
        marks('#02073750',[[x+1,y+4,w-1]]);
      }
      break;
    case 3:
      // Wind-swept sand, gravel and a single shallow ripple.
      marks('#66270035',[[6,13,4],[10,12,11],[21,11,6],[28,10,2],[23,37,3],[36,25,4],[7,29,2],[33,26]]);
      marks('#ffd56e37',[[9,11,8],[18,10,6],[26,9,3],[35,24,3],[23,36,2],[6,28,2],[17,23,2]]);
      break;
    case 4:
      marks('#789ace33',[[3,16,5],[7,15,5],[12,14,3],[30,30,9],[38,29,2],[16,38,4],[26,5,2]]);
      marks('#fcffff68',[[3,15,4],[7,14,3],[11,13,3],[30,29,7],[35,28,4],[15,37,3],[27,19,3],[28,18,1,3]]);
      break;
    case 5:
      c.globalAlpha=tile===186?1:.55;
      marks('#27031d47',[[4,20,3],[7,19,5],[12,18,8],[19,17,4],[28,34,8],[36,33,6],[19,9,2],[26,13,3]]);
      marks('#ff561832',[[8,18,2],[14,17,5],[20,16,3],[30,33,5],[36,32,4],[19,8,2]]);
      marks('#ffc34029',[[14,17,2],[36,32,2]]);
      break;
  }
  return canvas;
}
