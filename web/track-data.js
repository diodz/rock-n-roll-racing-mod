// The course format travels with an invitation and its input journal. The
// engine receives only bounded scalar fields, never a map or executable data.
export const SERIES=255, FIRST_TRACK=240, MAX_TRACKS=8, MAX_ROUNDS=12, CHILE=10;
export const worlds=['Career planet','Chem VI','Drakonis','Bogmire','New Mojave','NHO','Inferno',
  'Aurelia','Helion','Vesper','Chile Central'];
export const climates=['Current conditions','Industrial','Badlands','Wetlands','Desert','Ice','Volcanic',
  'Emerald rain','Copper dust','Polar night','Andean sunset'];
// The portable course packet accepts ASCII names. Use local spelling on signs.
export function venueName(world,name){
  return world===CHILE && name==='Valparaiso'?'Valparaíso':name;
}
export function conditions(world,name){
  if(world===CHILE)switch(name){
    case 'Santiago':return 'Cerro San Cristóbal';
    case 'Valparaiso':return 'Cerros del puerto';
    case 'Valle de Colchagua':return 'Viñas de Santa Cruz';
    case 'Portillo':return 'Laguna del Inca';
  }
  return climates[world];
}
const kinds=['slip','damage','cash','charge','repair'];
const integer=(n,lo,hi)=>Number.isInteger(n)&&n>=lo&&n<=hi;
const keys=(o,list)=>o && typeof o==='object' && !Array.isArray(o) &&
  Object.keys(o).length===list.length && list.every(k=>Object.hasOwn(o,k));
const validName=s=>typeof s==='string' && s===s.trim() && /^[A-Za-z0-9][A-Za-z0-9 -]{0,30}$/.test(s);
export function isStraight(route,cell){
  const i=route.indexOf(cell),n=route.length;
  return n>2 && i>=0 && route[(i+n-1)%n]+route[(i+1)%n]===2*cell;
}
export function adjacent(a,b){
  return Math.abs(a%8-b%8)+Math.abs((a>>3)-(b>>3))===1;
}
export function courseProblem(track){
  if(!track)return 'Choose a track.';
  const {route,hills,hazards,pickups}=track;
  if(!Array.isArray(route)||route.length<16)return 'Draw a loop through at least 16 squares.';
  if(route.length>64||new Set(route).size!==route.length)return 'Use each square only once.';
  for(let i=0;i<route.length;i++){
    if(!integer(route[i],0,63))return 'Stay inside the grid.';
    if(i && !adjacent(route[i-1],route[i]))return 'Join neighboring squares along a shared edge.';
  }
  if(!adjacent(route.at(-1),route[0]))return 'Connect the two ends to close your loop.';
  if(!isStraight(route,route[0]))return 'Place the start on a straight.';
  const used=new Set([route[0]]);
  for(const list of [hills,hazards,pickups]){
    if(!Array.isArray(list)||list.length>(list===pickups?32:64))return 'Check the number of track features.';
    for(const item of list){
      if(list===pickups && (!keys(item,['cell','kind'])||!kinds.includes(item.kind)))return 'Choose a pickup type.';
      const cell=list===pickups?item.cell:item;
      if(!integer(cell,0,63)||!isStraight(route,cell)||used.has(cell))
        return 'Use one feature per straight and leave the start clear.';
      used.add(cell);
    }
  }
  return '';
}

export function starterTrack(){
  return {name:'Skyline',route:[58,57,56,48,40,32,24,16,17,18,10,2,3,4,5,6,7,15,23,31,30,29,37,45,46,47,55,63,62,61,60,59],
    hills:[40,4,61],hazards:[17,37],pickups:[{cell:24,kind:'cash'},{cell:6,kind:'charge'},
      {cell:23,kind:'repair'},{cell:55,kind:'cash'}]};
}
export function firstSeries(){
  return {v:1,name:'Skyline Cup',tracks:[starterTrack()],rounds:[{track:FIRST_TRACK,laps:3,world:7}]};
}
export function exampleSeries(){
  const s=firstSeries();
  s.name='Frontier Cup';
  s.tracks.push({name:'Solar Bend',route:[60,59,58,57,56,48,40,41,42,34,26,25,24,16,8,0,1,2,3,11,19,20,21,13,5,6,7,15,23,31,39,47,55,63,62,61],
    hills:[58,16,31],hazards:[34,20,55],pickups:[{cell:41,kind:'charge'},{cell:1,kind:'cash'},
      {cell:13,kind:'repair'},{cell:39,kind:'slip'},{cell:62,kind:'charge'}]});
  s.rounds.push({track:FIRST_TRACK+1,laps:2,world:8},{track:37,laps:3,world:9});
  return s;
}
export function chileSeries(){
  const tracks=[
    // A fast avenue along the Mapocho, then a pair of city blocks.
    {name:'Santiago',route:[60,59,58,57,56,48,40,32,24,25,26,18,10,11,12,13,14,22,30,29,28,36,44,45,46,47,55,63,62,61],
      hills:[40,45],hazards:[25,36],pickups:[{cell:58,kind:'charge'},{cell:18,kind:'repair'},
        {cell:12,kind:'cash'},{cell:22,kind:'charge'},{cell:55,kind:'repair'},{cell:62,kind:'cash'}]},
    // Leave the waterfront for steep, closely spaced turns in the cerros.
    {name:'Valparaiso',route:[31,39,47,55,63,62,61,53,45,44,43,51,59,58,57,49,41,33,25,26,27,19,20,21,13,5,6,7,15,23],
      hills:[47,53,51,41,13],hazards:[44,26],pickups:[{cell:55,kind:'charge'},{cell:62,kind:'cash'},
        {cell:58,kind:'repair'},{cell:33,kind:'cash'},{cell:20,kind:'slip'},{cell:6,kind:'cash'},{cell:15,kind:'charge'}]},
    // Two long passing straights flank a tight detour between vineyard rows.
    {name:'Valle de Colchagua',route:[52,51,50,49,41,33,25,17,9,10,11,19,27,28,29,21,13,14,15,23,31,39,47,55,54,53],
      hills:[33,19,31],hazards:[21,47],pickups:[{cell:41,kind:'charge'},{cell:17,kind:'cash'},
        {cell:10,kind:'repair'},{cell:28,kind:'cash'},{cell:14,kind:'cash'},{cell:39,kind:'repair'},{cell:54,kind:'charge'}]},
    // The long approach gives way to the switchbacks of Los Caracoles.
    {name:'Portillo',route:[47,39,31,23,15,7,6,5,4,3,2,1,0,8,16,17,18,19,20,21,29,37,36,35,34,33,41,49,50,51,52,53,61,62,63,55],
      hills:[23,5,3,18,35,51],hazards:[15,8,29,41],pickups:[{cell:31,kind:'charge'},{cell:6,kind:'cash'},
        {cell:1,kind:'repair'},{cell:20,kind:'charge'},{cell:36,kind:'cash'},{cell:34,kind:'slip'},
        {cell:50,kind:'repair'},{cell:62,kind:'charge'}]}
  ];
  const rounds=[3,2,3,2].map((laps,i)=>({track:FIRST_TRACK+i,laps,world:CHILE}));
  return {v:1,name:'Chile Central',tracks,rounds};
}
export function trackName(series,id){
  return id===37?'Switchback 37':id<FIRST_TRACK?'Track '+id:series.tracks[id-FIRST_TRACK]?.name;
}
export function validateSeries(s){
  if(!keys(s,['v','name','tracks','rounds'])||s.v!==1||!validName(s.name))
    throw Error('Name your championship using up to 31 letters, numbers, spaces or hyphens.');
  if(!Array.isArray(s.tracks)||s.tracks.length>MAX_TRACKS||
    !Array.isArray(s.rounds)||!integer(s.rounds.length,1,MAX_ROUNDS))
    throw Error('Choose 1–12 rounds and up to eight custom tracks.');
  const names=new Set();
  const tracks=Array.from(s.tracks,(t,i)=>{
    if(!keys(t,['name','route','hills','hazards','pickups'])||!validName(t.name))
      throw Error('Name track '+(i+1)+' using up to 31 letters, numbers, spaces or hyphens.');
    if(names.has(t.name.toUpperCase()))throw Error('Give each track a different name.');
    names.add(t.name.toUpperCase());
    const problem=courseProblem(t);
    if(problem)throw Error(t.name+' · '+problem);
    return {name:t.name,route:[...t.route],hills:[...t.hills],hazards:[...t.hazards],
      pickups:t.pickups.map(({cell,kind})=>({cell,kind}))};
  });
  const rounds=Array.from(s.rounds,(r,i)=>{
    if(!keys(r,['track','laps','world'])||
        !(integer(r.track,1,37)||integer(r.track,FIRST_TRACK,FIRST_TRACK+tracks.length-1))||
        !integer(r.laps,1,9)||!integer(r.world,0,worlds.length-1))
      throw Error('Check track, planet and laps for round '+(i+1)+'.');
    return {track:r.track,laps:r.laps,world:r.world};
  });
  return {v:1,name:s.name,tracks,rounds};
}

export function seriesBytes(source){
  const {tracks,rounds}=validateSeries(source);
  const bytes=[82,78,83,49,tracks.length,rounds.length];
  for(const {track,laps,world} of rounds)bytes.push(track,laps,world);
  tracks.forEach(({name,route,hills,hazards,pickups},i)=>{
    bytes.push(FIRST_TRACK+i,3,route.length,hills.length,hazards.length,pickups.length,name.length,
      ...new TextEncoder().encode(name),...route);
    for(let n=1;n<=15;n++)bytes.push(route[Math.floor(n*route.length/16)]);
    for(const cell of hills)bytes.push(cell,0,1,2,3,2,1,0);
    for(const cell of hazards)bytes.push(cell,2,1);
    for(const {cell,kind} of pickups){
      const col=cell%8,row=cell>>3,x=190+24*(col-row),y=11+6*(col+row);
      bytes.push(x&255,x>>8,y,kinds.indexOf(kind));
    }
  });
  return Uint8Array.from(bytes);
}

export function installSeries(m,source){
  if(!source){
    if(m._rnr_series)m._rnr_series(0,0);
    return null;
  }
  const series=validateSeries(source),bytes=seriesBytes(series);
  if(!m._rnr_series)throw Error('Update the game on this device to play custom championships.');
  const p=m._malloc(bytes.length);
  if(!p)throw Error('Not enough memory to load the championship.');
  try{
    m.HEAPU8.set(bytes,p);
    if(!m._rnr_series(p,bytes.length))throw Error('The engine could not load this championship. Check the route and pickups.');
  }finally{m._free(p);}
  return series;
}
