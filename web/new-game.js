import {money,partList} from './career.js';
import {gearButtons,rallyModel,stockGear} from './motorsport.js';
import {hatchDraws,modelDraws} from './coachwork.js';

// Read-only projection of Session in rnr_session.c. The heap has a fixed
// size. Build JS objects only for rendering, diagnostics and old journals.
const pages=['hero','cars','garage','parts','ready'];
const messages=['','Already in your garage','Fully upgraded','','Replace car and lose parts?'];
// Borrowed until the next projection. No live machine addresses cross
// into the browser's art matcher. See MenuView in rnr_session.c.
function menuModels(m){
  const models=modelDraws(m);
  if(!models)return;
  const base=new Uint32Array(m.HEAPU8.buffer,models.background,256*224);
  for(const item of models.draws){
    const {x,y,heading}=item, width=heading<0?224:48,height=heading<0?120:48;
    const under=new Uint32Array(width*height);
    const left=Math.max(x,0),right=Math.min(256,x+width);
    if(left<right)for(let j=Math.max(0,y);j<Math.min(224,y+height);j++){
      under.set(base.subarray(j*256+left,j*256+right),(j-y)*width+left-x);
    }
    Object.assign(item,{width,height,under});
  }
  return models.draws;
}
// Mirrors RnrSpin. Copy the small record so queued frames never point into
// a later simulation tick or a restored game's heap.
export function prizeView(m) {
  const p=m._rnr_prize_view?.();
  if(!p)return;
  const v=m.HEAPU8.subarray(p,p+20);
  const data=new DataView(v.buffer,p,20);
  return {cash:data.getUint32(0,true),frame:data.getUint16(4,true),phase:v[6],
    player:v[7]+1,leader:v[8]+1,winner:v[10],prizes:Array.from(v.subarray(11,11+v[9])),
    travel:!!v[16],gap:v[17]*100,nitroButton:gearButtons[v[18]],guns:!!(v[19]&1),jets:!!(v[19]&2)};
}

export function menuView(m) {
  const start=m._rnr_menu_view(), bytes=m.HEAPU8.subarray(start,start+178);
  const [mode,player,hero,model,paint,planet,brightness,selector,title,labels,
    winner,fourth,globePhase,paletteReady]=bytes;
  return {mode,player,hero,model,paint,planet,brightness,selector,title,labels,
    winner,fourth,globePhase,paletteReady,globeLeft:m.HEAP16[(start+14)/2],
    models:bytes.subarray(16,19),paints:bytes.subarray(19,22),ranks:bytes.subarray(22,26),
    drivers:new Int8Array(bytes.buffer,start+26,4),sprites:bytes.subarray(30,114),
    globe:bytes.subarray(114,146),earth:bytes.subarray(146),hatches:hatchDraws(m),bodywork:menuModels(m)};
}
function label(code,value,d,gameplay) {
  if(code===3) return 'Need '+money(value)+' more';
  if(code===5) return 'Confirm '+money(value)+'?';
  if(code===6) return 'Installed '+partList(d,gameplay).find(item=>item.i===value)?.name;
  return messages[code] || '';
}
export function sessionView(m,gameplay,fleet,vehicles) {
  const w=new Uint32Array(m.HEAPU8.buffer,m._rnr_play_view(),86);
  const events=w.subarray(69,75);
  function driver(i) {
    const p=i*21;
    const d={hero:w[p]|0,model:w[p+1]|0,cash:w[p+3],levels:Array.from(w.subarray(p+4,p+11)),
      wins:w[p+11],races:w[p+12],points:w[p+13],total:w[p+14],bonus:w[p+15],
      last:w[p+16]?{rank:w[p+17],prize:w[p+18],points:w[p+19],bonus:w[p+20]}:null};
    const car=fleet?.cars[fleet.seats[i+2]-1];
    if(car){d.equipment=car.equipment;d.design=car.name;}
    else if(vehicles?.[d.model]){
      d.equipment=vehicles[d.model].equipment;
      d.capacity=vehicles[d.model].capacity;
    }
    const nitro=m._rnr_prize_button?.(i+2);
    if(nitro && d.model>=0)d.equipment=(d.equipment??stockGear[d.model]??stockGear[3]).map((id,j)=>j===nitro-1?6:id);
    if((w[p+2]|0)>=0) d.paint=w[p+2];
    return d;
  }
  function round() {
    if(!w[55])return null;
    const r={planet:w[56],division:w[57]?'B':'A',race:w[58],target:w[59],originalHeroes:[w[60],w[61]]};
    if(vehicles?.[rallyModel])r.rally=true;
    return r;
  }
  function career() {
    // v1 journals hashed JSON in insertion order, including absent fields.
    const drivers=[driver(0),driver(1)];
    const menus=w[54]?Array.from({length:w[54]},(_,i)=>{
      const p=42+i*6, page=pages[w[p]];
      return w[p+3]?{page,native:true}:{page,choice:w[p+1],confirm:!!w[p+2],
        message:label(w[p+4],w[p+5],drivers[i],gameplay)};
    }):null;
    const c={drivers,menus,round:round(),entrants:w[62]};
    if(gameplay) c.gameplay=gameplay;
    if(w[64]) Object.assign(c,{nativeCount:w[64],turn:w[65],phase:w[66]});
    if(w[85]&1) c.preGrid=!!w[63];
    if((w[67]|0)>=0) c.results=!!w[67];
    if((w[68]|0)>=0) c.champion=w[68];
    return c;
  }
  return {
    events,career,round,
    get results(){return w[67]===1;},
    get champion(){return (w[68]|0)<0?undefined:w[68];},
    get choice(){return w[75];},
    get seats(){return w[76];},
    get setup(){return !!w[77];},
    get locked(){return !!w[78];},
    legacyHash(){
      let h=m._rnr_legacy_hash();
      const text=JSON.stringify({career:career(),events:Array.from(events),choice:w[75],seats:w[76],
        setup:!!w[77],locked:!!w[78],confirmFrames:w[79],awaitingNeutral:w[80],
        disarmed:Uint8Array.from(w.subarray(81,85))});
      for(let i=0;i<text.length;i++) h=Math.imul(h^text.charCodeAt(i),16777619);
      return h>>>0;
    }
  };
}

// Only the old offline save path needs object-to-word conversion. The C
// importer validates the staged fields before touching the active session.
export function restoreLegacy(m,{bytes,career:c,choice=0,bank,seats=2,circuit=0,speed=100}) {
  const start=m._rnr_play_legacy();
  const w=new Uint32Array(m.HEAPU8.buffer,start,69);
  if(c) {
    if(c.drivers?.length!==2 || (c.menus && c.menus.length>2)) return false;
    for(const [i,d] of c.drivers.entries()) {
      if(d.levels?.length!==7) return false;
      const last=d.last;
      w.set([d.hero,d.model,d.paint??-1,d.cash,...d.levels,d.wins,d.races,d.points,d.total,d.bonus,
        +!!last,last?.rank,last?.prize,last?.points,last?.bonus],i*21);
    }
    for(const [i,menu] of (c.menus||[]).entries()) {
      const message=menu.message||'';
      let code=messages.indexOf(message), value=0;
      if(message.startsWith('Need ')||message.startsWith('Confirm ')) {
        code=message.startsWith('Need ')?3:5;
        value=Number(message.replace(/\D/g,''));
      } else if(message.startsWith('Installed ')) {
        code=6;
        value=partList(c.drivers[i]).find(item=>'Installed '+item.name===message)?.i??0;
      }
      w.set([pages.indexOf(menu.page),menu.choice,+!!menu.confirm,+!!menu.native,Math.max(code,0),value],42+i*6);
    }
    const r=c.round;
    w.set([c.menus?.length,+!!r,r?.planet,+(r?.division==='B'),r?.race,r?.target,
      r?.originalHeroes?.[0],r?.originalHeroes?.[1],c.entrants,+!!c.preGrid,c.nativeCount,
      c.turn,c.phase,c.results??-1,c.champion??-1],54);
  }
  if(bank) {
    // Legacy saves contain a four-byte header and three 26-byte menu records.
    if(bank.length!==4+3*26) return false;
    m.HEAPU8.set(bank,start+w.byteLength);
  }
  m.FS.writeFile('/race.scsnap',bytes);
  return m._rnr_play_import(choice,seats,circuit,speed);
}
