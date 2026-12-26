// Family hosts edit a private draft. Only validated rules reach the game or
// invitation. Stock previews come from this browser's own copy.
import {money} from '../career.js';
import {libraryView} from '../library.js';
import {createCreator,bonusHint} from '../creator.js';
import {builtInDrivers as heroes,fieldUnit} from '../characters.js';
import {openTrackEditor,cupLabel,createCupMenu} from '../track-editor.js';
import {SERIES} from '../track-data.js';
import {coursePreview} from '../courses.js';
import {circuits,original,shortcutOptions,validTrack,validateRules,selectableCount,
  opponentStyles,opponentSkills,opponentSummary} from './rules.js';
import {createEditorModel,familySettings,useFamily,presetRules,toRules,valuesFor} from './editor-model.js';
import {listPresets,savePreset,deletePreset,savedLabel,parsePreset,familySnapshot,serializePreset,maxPresetBytes} from './editor-presets.js';
import {editorArt} from './editor-art.js';

import {fleetEditor} from './fleet-editor.js';
import {tourNames,stockVehicles,dealerPaints,slots,gearNames,gearButtons,weaponIds,fullWeaponDamage,
  dealerNames as models,rallyModel,pocketRocket,minigun,dynamite,grapplingHook,inferno,roundsPerCharge,baseModel,baseItem} from '../motorsport.js';

const pages={Race:'frames',Economy:'economy',Vehicles:'vehicles',Fleet:'fleet',Weapons:'weapons',Upgrades:'upgrades',
  Drivers:'characters',Difficulty:'tuning',Presets:'bookmark'};
const paths={
  weapons:'M12 2v5m0 10v5M2 12h5m10 0h5M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0M10 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  fleet:'M4 5h16v4H4zM4 13h16v5H4zM7 7h2m-2 8h2M15 7h2m-2 8h2M6 18v2m12-2v2',
  bookmark:'M5 3h14v18l-7-5-7 5z',
  economy:'M3 11a6 2.7 0 1 1 12 0a6 2.7 0 1 1-12 0M3 11v8c0 3 12 3 12 0v-8M3 15c0 3 12 3 12 0M9 8V5a6 2.7 0 0 1 12 0v10c0 1-3 2-6 2M9 5c0 3 12 3 12 0M15 12q6 0 6-3',
  upgrades:'M14 4a6 6 0 0 0-2 7l-9 8 2 3 9-9a6 6 0 0 0 7-7l-4 4-3-3 4-4q-2-1-4 1',
  tuning:'M3 5h3m4 0h11M3 12h11m4 0h3M3 19h5m4 0h9M6 5a2 2 0 1 0 4 0 2 2 0 0 0-4 0M14 12a2 2 0 1 0 4 0 2 2 0 0 0-4 0M8 19a2 2 0 1 0 4 0 2 2 0 0 0-4 0',
  trash:'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  characters:'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21v-2a8 6 0 1 1 16 0v2z',
  vehicles:'M3 11l3-6h12l3 6M2 11h20v8H2zM5 15h2M17 15h2M5 19v2M19 19v2',
  frames:'M3 2v20M3 4q4-3 9 0t9 0v11q-4 3-9 0T3 15M3 9q4-3 9 0t9 0M9 3v11M15 5v11',
};
const labels={topSpeed:'Top speed',acceleration:'Acceleration',tireGrip:'Tire grip',cornering:'Cornering',jump:'Jump',health:'Health'};
const effects={Engine:['topSpeed','acceleration'],Tires:['tireGrip','cornering'],Armor:['health'],Suspension:['jump']};
const equipment=['bearClaw','plasma','slipsauce','missile','beam','scatterpack','nitro','jets'];
const rivals=['Match game difficulty','Rookie','Veteran','Warrior'];
const rewards=['1st place','2nd place','3rd place','4th place'];
const formatLaps=rows=>rows.map(pair=>pair.join('=')).join(', ');
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const el=(tag,cls,text)=>{
  const n=document.createElement(tag);
  if(cls)n.className=cls;
  if(text!=null)n.textContent=text;
  return n;
};
function block(cls,...children){
  const row=el('div',cls);row.append(...children);return row;
}
function icon(name){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
  const path=document.createElementNS(svg.namespaceURI,'path');
  path.setAttribute('d',paths[name]);svg.append(path);return svg;
}
const title=text=>el('h3','ed-title',text);
const hint=text=>el('p','ed-hint',text);
const cash=n=>n==null?'—':money(n);
const choices=(name,options,current,onchange)=>{
  const select=el('select');
  select.setAttribute('aria-label',name);
  options.forEach(([id,text])=>select.add(new Option(text,id)));
  select.value=current;select.onchange=()=>onchange(+select.value);
  return select;
};
function labeled(text,control){
  const label=el('label','ed-choice');label.append(text,control);return label;
}
function readLaps(text){
  if(!text.trim())return [];
  const rows=text.split(',').map(s=>{
    const pair=/^\s*(\d{1,3})\s*=\s*([1-9])\s*$/.exec(s);
    if(!pair || !validTrack(+pair[1]))throw Error('Choose an available track and 1–9 laps. For example, 1=3, 37=4.');
    return [+pair[1],+pair[2]];
  }).sort((a,b)=>a[0]-b[0]);
  if(rows.some(([id],i)=>id===rows[i-1]?.[0]))throw Error('Enter each track only once in Race.');
  return rows;
}

export function openEditor({panel,body,gameBytes,rules,revision,readFamily,saveFamily,localServer=false,apply}){
  gameBytes=libraryView(gameBytes);
  const model=createEditorModel(gameBytes),art=editorArt(gameBytes);
  const {bounds,planets,availability}=model,keys=Object.keys(bounds);
  const applied=validateRules(rules),initial=valuesFor(model,applied);
  let saved=[];
  try{saved=listPresets();}catch{/* Show the storage error in Presets. */}
  let values={...initial},speed=applied.speed,circuit=applied.circuit,lapText=formatLaps(applied.laps);
  let wheelSkills=!!applied.wheelSkills;
  let jetSkips=applied.jetSkips??0;
  const profiles=rules=>rules.opponents?.slice()??[0,0,0,0];
  let opponents=profiles(applied);
  let series=applied.series, fleet=structuredClone(applied.fleet),tour=applied.tour;
  const cupMenu=createCupMenu();
  // Keep the old rule fingerprint when no dealer overrides were supplied.
  // An explicit stock setup in a saved Family preset is meaningful too.
  const stock=stockVehicles();
  let vehicles=structuredClone(applied.vehicles??stock),explicitVehicles=!!applied.vehicles;
  const defaultWeaponDamage=fullWeaponDamage();
  const initialDamage=fullWeaponDamage(applied.weaponDamage);
  let weaponDamage=initialDamage.slice();
  let parked;
  let custom=structuredClone(applied.drivers??[]);
  let hiddenDrivers=applied.hiddenDrivers?.slice()??[];
  let family,reading,navigation=0,selectedPreset=revision?'Family':undefined;
  let saving=false,stale=false,published=false;
  let car=2,driver=0,group='Engine',page='Race',live=true;
  const fields=new Map(),validOnly=[],updates=[];
  const nav=el('nav','ed-nav'),content=el('div','ed-content'),status=el('span','ed-status');
  const notice=el('p','ed-notice'),badge=el('span','ed-active');
  nav.setAttribute('aria-label','Gameplay sections');
  content.setAttribute('role','region');content.setAttribute('aria-label','Edit race settings');
  status.setAttribute('role','status');notice.setAttribute('role','alert');
  panel.classList.add('editing');
  const warn=e=>{notice.textContent=e.message||String(e);};
  function button(text,fn,cls){
    const b=el('button',cls,text);b.type='button';
    b.onclick=async()=>{
      notice.textContent='';
      try{await fn();}catch(e){warn(e);}
    };
    return b;
  }
  function draftRace(){
    return {...original(),wheelSkills,speed,circuit,laps:circuit===SERIES?[]:readLaps(lapText),...(jetSkips?{jetSkips}:{}),
      ...(explicitVehicles || !same(vehicles,stock)?{vehicles}:{}),
      ...(!same(weaponDamage,defaultWeaponDamage)?{weaponDamage}:{}),
      ...(opponents.some(Boolean)?{opponents}:{}),
      ...(hiddenDrivers.length?{hiddenDrivers}:{}),
      ...(circuit===SERIES?{series}:{}),...(custom.length?{drivers:custom}:{}),...(fleet?{fleet}:{}),...(tour?{tour}:{})};
  }
  const current=()=>toRules(model,values,draftRace());
  const keepComputers=rules=>presetRules(model,rules,values.difficulty,opponents);
  const familyDraft=()=>useFamily(model,draftRace(),values.difficulty,family);
  function matchesFamily(next){
    if(!next)return false;
    if(!family && !revision)return false;
    const balance=family?.values??initial;
    return keys.every(k=>k==='difficulty'||values[k]===balance[k]) &&
      !!next.wheelSkills===!!(family?.rules??applied).wheelSkills &&
      same(next.vehicles??stock,(family?.rules??applied).vehicles??stock) &&
      same(fullWeaponDamage(next.weaponDamage),fullWeaponDamage((family?.rules??applied).weaponDamage)) &&
      (family?.keepDrivers || (same(next.drivers,(family?.rules??applied).drivers) &&
        same(next.hiddenDrivers,(family?.rules??applied).hiddenDrivers)));
  }
  function changes(){
    let total=keys.filter(k=>initial[k]!==values[k]).length+Number(speed!==applied.speed)+Number(circuit!==applied.circuit);
    total+=Number(wheelSkills!==!!applied.wheelSkills);
    total+=Number(jetSkips!==(applied.jetSkips??0));
    total+=opponents.filter((code,i)=>code!==(applied.opponents?.[i]??0)).length;
    const originalVehicles=applied.vehicles??stock;
    const edited=models.filter((_,i)=>!same(vehicles[i],originalVehicles[i])).length;
    total+=edited||Number(explicitVehicles!==!!applied.vehicles);
    total+=weaponIds.filter(id=>weaponDamage[id]!==initialDamage[id]).length;
    total+=Number(!same(hiddenDrivers,applied.hiddenDrivers??[]));
    try{total+=Number(!same(circuit===SERIES?[]:readLaps(lapText),applied.laps));}catch{total++;}
    return total+Number(!same(fleet,applied.fleet))+Number(!same(tour,applied.tour))+Number(circuit===SERIES && !same(series,applied.series))+Number(!same(custom,applied.drivers??[]));
  }
  function load(next,selection){
    selectedPreset=selection;
    published=false;
    values=valuesFor(model,next);
    opponents=profiles(next);
    vehicles=structuredClone(next.vehicles??stock);explicitVehicles=!!next.vehicles;
    weaponDamage=fullWeaponDamage(next.weaponDamage);
    parked=undefined;
    if(!vehicles[car])car=2;
    custom=structuredClone(next.drivers??[]);
    hiddenDrivers=next.hiddenDrivers?.slice()??[];
    series=next.series;fleet=structuredClone(next.fleet);tour=next.tour;
    wheelSkills=!!next.wheelSkills;
    speed=next.speed;jetSkips=next.jetSkips??0;circuit=next.circuit;lapText=formatLaps(next.laps);render();
  }
  function replace(next,selection){
    if(custom.length && !same(custom,next.drivers??[])){
      if(!confirm('Replace your custom drivers and settings? Save a preset first to keep this roster.'))return;
    }else if(changes() && !confirm('Replace your pending changes with this preset?'))return;
    load(next,selection);
  }
  function fieldName(key){
    const [kind,i,stat]=key.split('.');
    if(kind==='car')return models[i]+' '+(labels[stat]||'price');
    if(kind==='driver')return heroes[i]+' '+labels[stat];
    if(kind==='upgrade')return labels[i]+' level '+stat;
    if(kind==='points')return planets[stat]+' '+(i==='solo'?'solo':'multiplayer')+' points';
    if(kind==='price')return stat?i+' level '+stat+' price':art.partName('Equipment',equipment.indexOf(i))+' price';
    return kind==='prize'?rewards[i-1]:'Starting cash';
  }
  const invalid=key=>{
    const [lo,hi,step]=bounds[key],v=values[key];
    return !Number.isInteger(v)||v<lo||v>hi||v%step!==0;
  };
  function validate(){
    try{if(circuit!==SERIES)readLaps(lapText);}catch(e){return e.message;}
    const key=keys.find(invalid);
    if(key){
      const [lo,hi,step]=bounds[key],fmt=step===1000?money:n=>n.toLocaleString('en-US');
      const unit=fieldUnit(key);
      if(unit>1)return fieldName(key)+' must be '+lo/unit+'–'+hi/unit+' in steps of '+step/unit+'.';
      return fieldName(key)+' must be '+fmt(lo)+'–'+fmt(hi)+(step>1?' in steps of '+fmt(step):'')+'.';
    }
    if(values.startingCash<Math.min(...[2,3,4].map(i=>values['car.'+i+'.price'])))
      return 'Starting cash must cover at least one car on Chem VI.';
    for(const [part,stats] of Object.entries(effects))for(const stat of stats)for(let i=1;i<=3;i++){
      if(values['upgrade.'+stat+'.'+i]<values['upgrade.'+stat+'.'+(i-1)])
        return part+' level '+i+' cannot lower '+labels[stat].toLowerCase()+'. Check Upgrades.';
    }
    try{current();}catch(e){return e.message;}
    return '';
  }
  const discard=button('Discard',()=>load(applied,revision?'Family':undefined));
  const use=button('Use these rules',()=>{
    const next=current();
    const follow=selectedPreset==='Family' && matchesFamily(next);
    if(follow && stale)throw Error('Family settings changed. Reload Family in Presets first.');
    return apply(next,follow?(family?.revision??revision):undefined);
  },'primary');
  function refresh(){
    const problem=validate(),count=changes();
    const next=problem?null:current();
    const matches=next ? saved.filter(p=>same(keepComputers(p.rules),next))
      .map(p=>savedLabel(p.name,saved)) : [];
    if(next && same(next,keepComputers(original())))matches.unshift('Original');
    if(matchesFamily(next))matches.push('Family');
    else published=false;
    const active=matches.includes(selectedPreset)?selectedPreset:matches[0];
    badge.textContent=active||'Custom';
    badge.title=badge.textContent;
    status.textContent=problem||(count?count+' pending change'+(count===1?'':'s'):'No pending changes');
    status.classList.toggle('ed-invalid',!!problem);
    discard.disabled=saving||!count;
    use.disabled=saving||!!problem;
    for(const b of validOnly)b.disabled=saving||!!problem;
    for(const [key,{wrap,input,range,amount}] of fields){
      wrap.classList.toggle('ed-changed',values[key]!==model.original[key]);
      input.setAttribute('aria-invalid',String(invalid(key)));
      if(range)range.value=input.value||range.min;
      if(amount)amount.textContent=cash(values[key]);
    }
    for(const update of updates)update(active);
  }
  function field(key,name,{short=name,slider=false}={}){
    const unit=fieldUnit(key),[lo,hi,step]=bounds[key].map(n=>n/unit),currency=step===1000;
    const wrap=el('div','ed-field'+(slider?' ed-slider':''));
    const input=el('input'),label=el('label','',short);
    input.id='field-'+key;input.type='number';input.inputMode=unit>1?'decimal':'numeric';
    input.min=lo;input.max=hi;input.step=step;input.value=values[key]==null?'':values[key]/unit;
    input.setAttribute('aria-label',name);label.htmlFor=input.id;
    const fmt=currency?money:String;
    input.title=name+' · '+fmt(lo)+'–'+fmt(hi)+' · Original '+fmt(model.original[key]/unit);
    wrap.append(label);
    let range,amount;
    if(slider){
      range=el('input');range.type='range';range.min=lo;range.max=hi;range.step=step;
      range.setAttribute('aria-label',name+' slider');
      range.oninput=()=>{input.value=range.value;input.oninput();};wrap.append(range);
    }
    if(currency){
      amount=el('span');amount.setAttribute('aria-hidden','true');
      wrap.append(block('ed-money',input,amount));
    }else if(key.startsWith('driver.')){
      const plus=el('span','','+');plus.setAttribute('aria-hidden','true');
      wrap.append(block('ed-bonus',plus,input));
    }else wrap.append(input);
    input.oninput=()=>{notice.textContent='';values[key]=input.value===''?null:input.valueAsNumber*unit;refresh();};
    fields.set(key,{wrap,input,range,amount});return wrap;
  }
  function heading(text,test){
    const reset=button('Reset',()=>{
      for(const k of keys)if(test(k))values[k]=model.original[k];
      render();
    },'ed-reset');
    reset.setAttribute('aria-label','Reset '+text);
    return block('ed-row',title(text),reset);
  }
  function race(){
    const route=coursePreview();
    const laps=el('input');laps.value=lapText;laps.placeholder='1=3, 37=4';laps.maxLength=7*255;
    laps.oninput=()=>{lapText=laps.value;notice.textContent='';refresh();};
    const reset=button('Reset',()=>{wheelSkills=false;speed=100;jetSkips=0;circuit=0;lapText='';tour=undefined;render();},'ed-reset');
    reset.setAttribute('aria-label','Reset race options');
    const tracks=button('Track editor',()=>openTrackEditor({series,onUse:next=>{
      series=next;circuit=SERIES;render();
    }}));
    const cups=cupMenu(series);
    const choicesList=[...circuits,...cups.map(({id,label})=>[id,label])];
    const wheels=button('',()=>{wheelSkills=!wheelSkills;refresh();},'ed-wheel-switch');
    wheels.setAttribute('role','switch');
    wheels.setAttribute('aria-label','Wheeled car upgrades');
    updates.push(()=>{
      wheels.setAttribute('aria-checked',String(wheelSkills));
      wheels.textContent=wheelSkills?'On':'Off';
    });
    const options=block('ed-stack',block('ed-row',title('Race options'),reset),
      block('ed-row',el('strong',null,'Wheeled car upgrades'),wheels),
      hint('At speed, keep the gas on and hold Down while steering. Release Down for a boost. Auto gas works too. Steer during Jump Jets and land cleanly for a burst.'),
      hint('Dirt Devil, Marauder, Pocket Rocket and Air Blade get two extra engine and tire levels. See Upgrades for prices and unlocks.'),
      labeled('Speed',choices('Speed',[75,100,110].map(n=>[n,n+'%']),speed,n=>{speed=n;refresh();})),
      labeled('Shortcuts',choices('Shortcuts',shortcutOptions,jetSkips,n=>{jetSkips=n;refresh();})),
      hint('Jump Jets allow one shortcut per charge. Ordinary jumps can skip one checkpoint. Crossing the finish line in midair counts.'),
      labeled('Circuit',choices('Circuit',choicesList,circuit,n=>{
        const choice=cups.find(cup=>cup.id===n);
        if(choice)series=choice.series;
        circuit=choice?SERIES:n;
        render();
      })),
      block('te-launch',tracks,hint(circuit===SERIES?cupLabel(series):'Draw tracks and schedule a championship.')),
      route.element);
    if(circuit!==SERIES)options.append(
      hint('A selected circuit repeats each race. Choose Original order for the usual 36 tracks.'),
      labeled('Track laps',laps),
      hint('Use 37=4 for four laps on Switchback 37. Separate tracks with commas. Leave blank for default laps.'));
    updates.push(()=>{
      let rows;
      try{rows=readLaps(lapText);}catch{/* The status line explains invalid lap counts. */}
      laps.setAttribute('aria-invalid',String(!rows));
      route.update(circuit,rows);
    });
    const starters=block('ed-starters',...vehicles.slice(2).map((_,i)=>art.car(i+2)));
    const preview=block('ed-stack',title('New career'),starters,
      block('ed-line',el('span','','Starting cash'),el('strong','',cash(values.startingCash))),
      block('ed-line',el('span','','First prize'),el('strong','',cash(values['prize.1']))),
      block('ed-line',el('span','','Computer drivers'),el('strong','',values.difficulty?rivals[values.difficulty]:'Game difficulty')));
    if(opponents.some(Boolean))preview.append(hint('Computer seats · '+opponentSummary(opponents).join(' / ')));
    const formats=choices('Game mode',tourNames.map((n,i)=>[i,n]),tour?.mode??0,n=>{
      tour=n?{mode:n,target:n===1&&circuit===SERIES?series.rounds.length:3}:undefined;
      render();
    });
    const format=block('ed-format',labeled('Game mode',formats));
    options.firstChild.after(format);
    if(tour){
      const label=tour.mode===1?'Number of races':'Wins needed';
      format.append(labeled(label,choices(label,Array.from({length:12},(_,i)=>[i+1,i+1]),tour.target,n=>{
        tour={...tour,target:n};refresh();
      })));
      preview.append(hint(tour.mode===1?'Score 400, 200, 100 or 0 points per race. Most points wins. Ties go to most wins, then the better final finish.':
        'First to the target wins. Computer teams can win too.'),
        hint('Earn $5,000 for every consecutive podium after the first. Everyone advances together.'));
    }else preview.append(hint('Choose Points Cup or Win Chase for a shorter competition. Assign custom vehicles in Fleet.'));
    preview.append(hint('With 3 or 4 players, the last human gets one Comeback Spin per world at 800 points behind or when leaving the world.'));
    content.append(block('ed-split',options,preview),
      hint('New careers use these rules on every device. Saved careers keep their original settings.'));
  }
  function economy(){
    const balance=hint('');
    const priceFor=i=>values['car.'+baseModel(i)+'.price'];
    const compare=choices('Compare a car',models.slice(0,vehicles.length).map((n,i)=>[i,n+' · '+cash(priceFor(i))]),car,n=>{car=n;render();});
    updates.push(()=>{
      const price=priceFor(car),left=values.startingCash-price;
      balance.textContent=values.startingCash==null||price==null?'Enter cash and a price to compare.':
        car!==rallyModel&&!availability[car].includes(planets[0])?'Available later in the career.':
        left>=0?cash(left)+' left after purchase':cash(-left)+' more needed';
    });
    const left=block('ed-stack',heading('New career',k=>k==='startingCash'),field('startingCash','Starting cash'),
      block('ed-art',art.car(car)),compare,balance);
    const right=block('ed-stack',heading('Race rewards',k=>k.startsWith('prize.')),
      ...rewards.map((n,i)=>field('prize.'+(i+1),n)),
      hint('Each place pays the same on every planet. Cash changes in $1,000 steps.'));
    content.append(block('ed-split',left,right));
  }
  function picker(names,selected,draw,choose,cls){
    const strip=el('div','ed-picks '+cls);
    names.forEach((name,i)=>{
      const pick=button('',()=>{
        choose(i);render();
        content.querySelector('[data-index="'+i+'"]').focus({preventScroll:true});
        content.querySelector('.ed-profile .ed-availability')?.scrollIntoView({block:'nearest'});
      },'ed-pick');
      pick.dataset.index=i;pick.setAttribute('aria-pressed',String(i===selected));
      pick.setAttribute('aria-label',name);pick.title=name;
      pick.append(block('ed-thumb',draw(i)),el('span','',name));strip.append(pick);
    });
    content.append(strip);
    const item=strip.children[selected];
    strip.scrollLeft=item.offsetLeft-(strip.clientWidth-item.offsetWidth)/2;
  }
  const gearPrice=id=>cash(values['price.'+equipment[baseItem(id)]]);
  function weapons(){
    const units=['mine','shot','slick','missile','hit','projectile',null,null,'bullet','car',null,'0.2 s'];
    const grid=block('ed-equipment ed-weapons');
    const reset=button('Reset',()=>{
      weaponDamage=defaultWeaponDamage.slice();
      render();
      content.querySelector('.ed-reset').focus({preventScroll:true});
    },'ed-reset');
    reset.setAttribute('aria-label','Reset weapon damage');
    for(const id of weaponIds){
      const name=gearNames[id],base=defaultWeaponDamage[id];
      const input=el('input'),label=el('label','',name);
      input.id='weapon-damage-'+id;label.htmlFor=input.id;
      input.type='number';input.inputMode='decimal';input.step=0.5;input.min=0;input.max=12;
      input.value=weaponDamage[id]??'';
      input.setAttribute('aria-label',name+' damage');
      const detail=el('small','','Default '+base+'\u00a0HP per '+units[id]);
      detail.id=input.id+'-detail';
      input.setAttribute('aria-describedby',detail.id);
      input.oninput=()=>{
        notice.textContent='';
        weaponDamage[id]=input.value===''?null:input.valueAsNumber;
        refresh();
      };
      function step(up){
        const b=button(up?'+':'−',()=>{
          if(up)input.stepUp();else input.stepDown();
          input.oninput();
        });
        b.setAttribute('aria-label',(up?'Increase ':'Decrease ')+name+' damage');
        return b;
      }
      const down=step(false),up=step(true);
      const row=block('ed-piece ed-field ed-weapon',art.part('Equipment',id),block('',label,detail),
        block('ed-damage',down,input,up));
      updates.push(()=>{
        row.classList.toggle('ed-changed',weaponDamage[id]!==base);
        input.setAttribute('aria-invalid',String(!input.value||!input.validity.valid));
        down.disabled=weaponDamage[id]===0;
        up.disabled=weaponDamage[id]===12;
      });
      grid.append(row);
    }
    content.append(block('ed-row',title('Weapon damage'),reset),
      hint('Set 0–12 HP in steps of 0.5 for players and computer drivers. At 0 HP, knockback and skids still work.'),
      grid,hint('Half points add up across hits. Slipsauce deals damage only when a dropped slick causes a skid. Burning slicks use Inferno damage instead.'));
  }
  function loadout(setup,base){
    const kit=block(base?'ed-car-kit':'fleet-kit');
    // Wire order is SNES Y/A/X. The browser and touch pad show Xbox labels.
    slots.forEach((options,i)=>{
      const key=gearButtons[i],name=key+' button';
      const part=choices(name,options.map(id=>[id,gearNames[id]]),setup.equipment[i],n=>{
        const other=setup.equipment.indexOf(n);
        if(other!==-1)setup.equipment[other]=setup.equipment[i];
        setup.equipment[i]=n;
        refresh();
      });
      const image=block('ed-gear-icon'),price=el('span','ed-gear-price');
      const label=el('span','ed-gear-label',name);
      label.append(price);
      const row=block('ed-gear-row',image,labeled(label,part));
      let previous;
      updates.push(()=>{
        const id=setup.equipment[i];
        if(previous===id)return;
        previous=id;
        part.value=id;
        image.replaceChildren(art.part('Equipment',id));
        price.textContent=gearPrice(id);
        if(base)part.classList.toggle('ed-altered',id!==base.equipment[i]);
      });
      if(base){
        const limit=choices(key+' charge limit',Array.from({length:7},(_,j)=>[j+1,j+1]),
          setup.capacity[i],n=>{setup.capacity[i]=n;refresh();});
        row.append(labeled('Max',limit));
        updates.push(()=>limit.classList.toggle('ed-altered',setup.capacity[i]!==base.capacity[i]));
      }
      kit.append(row);
    });
    const fire=hint('');
    updates.push(()=>{
      const slot=setup.equipment.indexOf(minigun);
      fire.hidden=slot===-1;
      if(fire.hidden)return;
      const max=(setup.capacity?.[slot]??7)*roundsPerCharge;
      fire.textContent='Vulcan Minigun · Tap '+gearButtons[slot]+' for one shot or hold for six rounds per second. '+
        'Each bullet deals '+(weaponDamage[minigun]??'—')+' HP. Each charge gives six rounds at the VK Plasma Rifle price. Maximum starting ammo is '+max+'.';
    });
    const fuse=hint('');
    updates.push(()=>{
      const slot=setup.equipment.indexOf(dynamite);
      fuse.hidden=slot===-1;
      if(fuse.hidden)return;
      const hp=weaponDamage[dynamite];
      fuse.textContent='Dynamite · Tap '+gearButtons[slot]+' on the ground to drop a charge. After 2 seconds the blast hits every grounded car in the ring, including yours. '+
        (hp===0?'Jump or drive clear to avoid a spin.':'Jump or drive clear to avoid '+(hp??'—')+' HP of damage and a spin.');
    });
    const hook=hint('');
    updates.push(()=>{
      const slot=setup.equipment.indexOf(grapplingHook);
      hook.hidden=slot===-1;
      if(hook.hidden)return;
      hook.textContent='Grappling Hook · Tap '+gearButtons[slot]+' to hook a car straight ahead, even at long range. '+
        'The cable holds over bumps and releases on impact. If it turns red against a wall, it’s about to snap. '+
        'Use Jump Jets to cut the corner or pass over your rival and keep your speed. The target can jet to escape.';
    });
    const flame=hint('');
    updates.push(()=>{
      const slot=setup.equipment.indexOf(inferno);
      flame.hidden=slot===-1;
      if(flame.hidden)return;
      flame.textContent='Inferno Flamethrower · Hold '+gearButtons[slot]+' to spray. Each charge lasts one second. '+
        'Hits deal '+(weaponDamage[inferno]??'—')+' HP every 0.2 s. '+
        (weaponDamage[inferno]?'After contact, cars lose 1 more HP over two seconds. ':'')+
        'Oil burns for the rest of the race and can hurt you too. Dynamite explodes on contact with fire.';
    });
    return block('ed-stack',kit,fire,fuse,hook,flame,hint('Xbox and touch X, B, Y match P1 keys A, F, S. Pick an equipped item to swap buttons.'),
      hint((base?'Each button starts with one charge. Max sets its limit. ':'')+'Set damage in Weapons and prices per charge in Upgrades → Equipment.'));
  }
  function dealer(){
    const active=!!vehicles[rallyModel],rally=car===rallyModel;
    const names=active?models:[...models.slice(0,-1),'Add Pocket Rocket'];
    picker(names,car,art.car,i=>{
      if(i===rallyModel && !active)vehicles.push(parked??pocketRocket());
      car=i;
    },'ed-cars');
    const key='car.'+baseModel(car)+'.';
    const setup=vehicles[car],base=rally?pocketRocket():stock[car];
    const section=(text,reset,...actions)=>{
      const b=button('Reset',()=>{reset();render();},'ed-reset');
      b.setAttribute('aria-label','Reset '+text);
      return block('ed-row',title(text),block('ed-actions',...actions,b));
    };
    const paintChoices=block('ed-paints');
    const all=button('All 9',()=>{
      for(const [id] of dealerPaints)setup.paints|=1<<id;
      refresh();
    },'ed-reset');
    all.setAttribute('aria-label','Enable all paint colors');
    const preview=block('ed-art',art.car(car));
    for(const [id,name] of dealerPaints){
      const swatch=button('',()=>{setup.paints^=1<<id;refresh();},'ed-paint');
      swatch.append(art.car(car,id),el('span','',name));
      swatch.onpointerenter=swatch.onfocus=()=>preview.replaceChildren(art.car(car,id));
      paintChoices.append(swatch);
      updates.push(()=>swatch.setAttribute('aria-pressed',String(!!(setup.paints&(1<<id)))));
    }
    const overview=block('ed-stack ed-car-info',preview,
      block('ed-stack',title(models[car]),hint(rally?'Available in the fourth dealer bay on every planet.':
        'Available on '+new Intl.ListFormat('en').format(availability[car]))),
      field(key+'price','Dealer price'));
    if(rally || (active && car===3))overview.append(hint('Marauder and Pocket Rocket share the dealer price and base tuning. The hatch adds 8 acceleration and 1 cornering, with 2 less top speed.'));
    if(rally)overview.append(button('Remove Pocket Rocket',()=>{
      parked=vehicles.pop();car=2;render();
    },'ed-reset'));
    const paint=block('ed-stack',section('Dealer paint',()=>setup.paints=base.paints,all),paintChoices,
      hint('Choose at least five colors. Players pick one at the dealership.'));

    const armor=block('ed-car-armor');
    const inherited=[0,1,2,3].map(i=>values['upgrade.health.'+i]);
    const help=hint('');
    inherited.forEach((_,i)=>{
      const hp=el('input');
      hp.type='number';hp.inputMode='numeric';hp.min=1;hp.max=12;
      hp.value=(setup.armor??inherited)[i]??'';
      hp.setAttribute('aria-label','Armor level '+i+' health');
      hp.oninput=()=>{
        notice.textContent='';
        setup.armor??=[...inherited];
        setup.armor[i]=hp.value===''?null:hp.valueAsNumber;
        refresh();
      };
      armor.append(labeled(i?'Level '+i:'Base',hp));
      updates.push(()=>{
        hp.classList.toggle('ed-altered',!!setup.armor);
        hp.setAttribute('aria-invalid',String(!hp.value||!hp.validity.valid||
          !!(setup.armor && i && setup.armor[i]<setup.armor[i-1])));
      });
    });
    updates.push(()=>help.textContent=setup.armor?
      'Custom health for '+models[car]+'. Reset to follow Upgrades → Armor again.':
      'Follows Upgrades → Armor. Set 1–12 HP per level here to customize this car.');
    const tip=hint('');
    updates.push(()=>{
      const best=Math.max(...heroes.map((_,i)=>values['driver.'+i+'.topSpeed']),...custom.map(d=>d.bonus[0]));
      const top=values[key+'topSpeed']-(rally?2:0);
      const capped=top+values['upgrade.topSpeed.3']+best>48;
      tip.textContent=rally?'Pocket Rocket base · Top speed '+top+' · Acceleration '+(values[key+'acceleration']+8)+
        ' · Cornering '+(values[key+'cornering']+1)+'. ':'';
      tip.textContent+=capped?'Top speed caps at 48, including engine and driver bonuses.':'Base values apply before upgrades and driver bonuses.';
    });
    const weapons=block('ed-stack',section('Equipment',()=>{
      setup.equipment=base.equipment.slice();setup.capacity=base.capacity.slice();
    }),loadout(setup,base));
    const performance=block('ed-stack',section('Armor HP',()=>setup.armor=null),armor,help,
      heading(rally?'Marauder base tuning':'Base performance',k=>k.startsWith(key)),
      ...['topSpeed','acceleration','tireGrip','cornering','jump'].map(s=>field(key+s,labels[s],{slider:true})),tip);
    content.append(block('ed-split',overview,weapons),block('ed-split',paint,performance));
    if(fleet?.seats.some(Boolean))content.append(hint('Seats with a Fleet design use that design’s equipment and performance. Select Dealer car in Fleet to race this setup.'));
  }
  function drivers(){
    const count=el('strong','ed-roster-count');
    count.setAttribute('aria-live','polite');
    const customOnly=button('Custom only',()=>{hiddenDrivers=heroes.map((_,i)=>i);refresh();},'ed-reset');
    const showAll=button('Show all',()=>{hiddenDrivers=[];refresh();},'ed-reset');
    const help=hint('');
    content.append(block('ed-roster',block('ed-row',count,block('ed-actions',customOnly,showAll)),help));

    function availability(id){
      const input=el('input'),label=el('label','ed-availability');
      input.type='checkbox';input.dataset.driver=id;
      input.checked=!hiddenDrivers.includes(id);
      input.onchange=()=>{
        hiddenDrivers=hiddenDrivers.filter(n=>n!==id);
        if(!input.checked)hiddenDrivers.push(id);
        hiddenDrivers.sort((a,b)=>a-b);
        refresh();
      };
      label.append(input,'Available for selection');
      return label;
    }
    function mark(pick,id){
      const hidden=hiddenDrivers.includes(id);
      pick.classList.toggle('ed-hidden-driver',hidden);
      if(hidden)pick.setAttribute('aria-description','Hidden from Select Hero');
      else pick.removeAttribute('aria-description');
    }
    const creator=createCreator({drivers:custom,planets,changed:refresh,
      mark:(pick,i)=>mark(pick,heroes.length+i),
      availability:i=>availability(heroes.length+i),
      removed:i=>{
        // Custom IDs follow their position in the saved roster.
        const id=heroes.length+i;
        hiddenDrivers=hiddenDrivers.filter(n=>n!==id).map(n=>n>id?n-1:n);
      }});
    content.append(creator);
    picker(heroes,driver,art.driver,i=>driver=i,'ed-drivers');
    updates.push(()=>{
      const available=selectableCount({drivers:custom,hiddenDrivers});
      const limit=available===0?'Choose at least one driver.':available===1?'Solo play only.':
        available<4?'Up to '+available+' players.':'';
      count.textContent=available+' of '+(heroes.length+custom.length)+' drivers available';
      help.textContent=(limit?limit+' ':'')+'Choose who appears in Select Hero. Computer roles stay the same.';
      customOnly.disabled=!custom.length;
      showAll.disabled=!hiddenDrivers.length;
      for(const input of content.querySelectorAll('.ed-availability input'))
        input.checked=!hiddenDrivers.includes(+input.dataset.driver);
      content.querySelectorAll('.ed-drivers .ed-pick').forEach((pick,i)=>mark(pick,i));
      creator.querySelectorAll('.cc-picks button').forEach((pick,i)=>mark(pick,heroes.length+i));
    });
    const key='driver.'+driver+'.';
    const role=driver<7?'Driver':driver<13?planets[driver-7]+' boss':'Rival';
    const left=block('ed-stack ed-profile',block('ed-art ed-portrait',art.driver(driver)),
      block('ed-profile-name',title(heroes[driver]),hint(role),availability(driver)));
    const right=block('ed-stack',heading('Driver bonuses',k=>k.startsWith(key)),
      ...['topSpeed','acceleration','cornering','jump'].map(s=>field(key+s,labels[s],{slider:true})),
      hint(bonusHint),hint('Top speed caps at 48. Cornering helps you hold a turn. Jump reduces bounce and speed loss on hard landings.'));
    content.append(block('ed-split',left,right));
  }
  function upgrades(){
    const tabs=el('div','ed-tabs');
    for(const part of [...Object.keys(effects),'Equipment']){
      const tab=button(part,()=>{group=part;render();content.querySelector('.ed-tabs [aria-pressed=true]').focus({preventScroll:true});});
      tab.setAttribute('aria-pressed',String(group===part));tabs.append(tab);
    }
    content.append(tabs);
    if(group==='Equipment'){
      const grid=el('div','ed-equipment');
      equipment.forEach((item,i)=>grid.append(block('ed-piece',art.part(group,i),field('price.'+item,art.partName(group,i)))));
      for(const id of [minigun,dynamite,grapplingHook,inferno]){
        const amount=el('strong');
        updates.push(()=>amount.textContent=gearPrice(id));
        grid.append(block('ed-piece',art.part(group,id),block('ed-field',el('span','',gearNames[id]),amount)));
      }
      content.append(heading('Equipment prices',k=>equipment.some(name=>k==='price.'+name)),grid,
        hint('Vulcan Minigun uses the VK Plasma Rifle price. Each charge adds six rounds.'),
        hint('Dynamite uses the Bear Claw Mine price. Each charge gives one drop.'),
        hint('Inferno uses the Sundog Beam price. Each charge adds one second of fuel.'),
        hint('Grappling Hook uses the Rogue Missile price. Each charge fires one hook.'),
        hint('Each price buys one additional charge on any car or button. Prices change in $1,000 steps.'));
      return;
    }
    const stats=effects[group],price='price.'+group.toLowerCase()+'.';
    content.append(heading(group+' upgrades',k=>k.startsWith(price)||stats.some(s=>k.startsWith('upgrade.'+s+'.'))));
    const levels=el('div','ed-table');
    for(let i=0;i<4;i++){
      const name=block('ed-part',art.part(group,i),
        block('',el('small','',i?'Level '+i:'Standard'),el('strong','',art.partName(group,i))));
      const row=block('ed-level',name,i?field(price+i,group+' level '+i+' price',{short:'Price'}):el('span','ed-base','Included'));
      for(const s of stats){
        const base=!i && s!=='health';
        row.append(base?el('span','ed-base','Base'):
          field('upgrade.'+s+'.'+i,group+' level '+i+' '+labels[s],{short:(s==='health'?'':'+ ')+labels[s]}));
      }
      levels.append(row);
    }
    content.append(levels,hint(group==='Armor'?'Health is the total at each armor level. Higher levels must keep or increase health. Custom armor in Vehicles overrides these totals.':
      'Bonuses are totals above base performance. They must stay the same or increase at each level.'));
    if(group==='Armor')return;
    if(!wheelSkills){
      content.append(hint('Enable Wheeled car upgrades in Race for advanced parts, power slides and Jump Jet landings.'));
    }else if(group==='Suspension'){
      content.append(hint('On wheeled cars, each suspension level adds lift to Jump Jets for a longer flight.'));
    }else{
      const engine=group==='Engine';
      content.append(block('ed-stack',title('Wheeled cars after level 3'),
        hint(engine?'Bogmire \u00b7 Racing Engine ($75,000) adds 2 speed and 12 acceleration.':
          'Bogmire \u00b7 Racing Tires ($50,000) add 7 grip and 1 cornering.'),
        hint(engine?'New Mojave \u00b7 Supercharger ($100,000) adds 1 more speed and 12 acceleration. Top speed caps at 48.':
          'New Mojave \u00b7 Competition Tires ($75,000) add another 7 grip and 1 cornering.'),
        hint('Buy these in order. Trading in the car removes both upgrades.')));
    }
  }
  function difficulty(){
    const level=choices('Computer drivers',rivals.map((n,i)=>[i,n]),values.difficulty,n=>{values.difficulty=n;refresh();});
    level.id='field-difficulty';
    const reset=button('Reset',()=>{values.difficulty=0;opponents=[0,0,0,0];render();},'ed-reset');
    reset.setAttribute('aria-label','Reset computer drivers');
    const seats=block('ed-opponents',block('ed-opponent ed-columns',
      el('span','','Seat'),el('span','','Driving style'),el('span','','Skill')));
    const styles=['Original',...opponentStyles].map((name,i)=>[i,name]);
    const skills=opponentSkills.map((name,i)=>[i,name]);
    opponents.forEach((code,i)=>{
      const seat='P'+(i+1);
      const style=choices(seat+' driving style',styles,Math.ceil(code/3),update);
      const skill=choices(seat+' skill',skills,code?(code-1)%3:1,update);
      const inactive=new Option('—','');
      inactive.disabled=true;
      skill.add(inactive);
      const row=block('ed-opponent',el('strong','',seat),style,skill);
      function sync(){
        skill.disabled=!opponents[i];
        if(skill.disabled)skill.value='';
        row.classList.toggle('ed-changed',!!opponents[i]);
      }
      function update(){
        if(skill.value==='')skill.value='1';
        opponents[i]=+style.value ? 1+(+style.value-1)*3+(+skill.value) : 0;
        sync();refresh();
      }
      sync();seats.append(row);
    });
    const table=el('div','ed-table');
    planets.forEach((name,i)=>table.append(block('ed-world',el('strong','',name),
      field('points.solo.'+i,name+' solo points',{short:'Solo'}),
      field('points.multi.'+i,name+' multiplayer points',{short:'2–4 players'}))));
    content.append(block('ed-row',title('Computer drivers'),reset),
      labeled('Opponent difficulty',level),
      hint('Original follows the difficulty you choose in the game unless you override it here. Profiles apply only when the computer drives that seat.'),
      seats,hint('Choose a style to set skill. Cautious drivers leave more space. Aggressive drivers carry more speed into turns.'),
      heading('Qualifying points',k=>k.startsWith('points.')),table,
      hint('Use steps of 100 points. A win earns 400. With three or four players, one qualifying driver advances the group.'));
  }
  function receiveFamily(data){
    const snapshot=familySnapshot(model,data);
    return {...snapshot,values:valuesFor(model,snapshot.rules)};
  }
  async function reloadFamily(){
    if(saving)return;
    if((changes() || custom.length) && !confirm('Replace the drivers and tuning in your draft with the latest Family settings? Your race setup and computer driver settings will stay the same.'))return;
    const visit=++navigation;
    status.textContent='Loading Family settings…';
    let fresh;
    try{fresh=receiveFamily(await readFamily());}
    catch(e){if(live && visit===navigation)refresh();throw e;}
    if(!live || visit!==navigation)return;
    const next=useFamily(model,draftRace(),values.difficulty,fresh,{keepShortcuts:true});
    family=fresh;stale=false;
    load(next,'Family');
  }
  async function publish(){
    if(!family||saving||stale)return;
    const shared=familySettings(model,current());
    const names=shared.drivers?.map(d=>d.name).join(', ')||'Built-in drivers only';
    const hidden=shared.hiddenDrivers?.map(id=>heroes[id]??shared.drivers[id-heroes.length].name);
    const audience=localServer?'this laptop’s local games':'all approved devices';
    const replacement=family.rules.drivers && !shared.drivers ?
      'This removes all custom drivers from Family.\n\n':'';
    if(!confirm('Save Family settings for '+audience+'?\n\n'+replacement+
      names+(hidden?'\nHidden from Select Hero · '+hidden.join(', '):'')+
      '\n'+cash(values.startingCash)+' per driver\n\nThis shares the driver roster, portraits, voices, dealer vehicles, weapon damage, wheeled car upgrades and other gameplay tuning. Speed, shortcuts, circuits and computer settings stay local. Existing careers keep their rules.'))return;
    saving=true;published=false;refresh();nav.inert=content.inert=true;
    status.textContent='Saving Family settings…';
    try{
      const saved=receiveFamily(await saveFamily({revision:family.revision,rules:shared}));
      if(!live)return;
      family=saved;explicitVehicles=!!saved.rules.vehicles;selectedPreset='Family';published=true;
    }catch(e){
      if(e.status===409 || /Family settings changed/.test(e.message))stale=true;
      throw e;
    }finally{
      saving=false;nav.inert=content.inert=false;
      if(live)render();
    }
  }
  function presets(){
    const tools=el('div','ed-actions'),form=el('form','ed-form'),list=el('div','ed-list');
    const file=el('input');file.type='file';file.accept='application/json,.json';file.hidden=true;
    file.onchange=async()=>{
      const selected=file.files[0];if(!selected)return;
      try{
        if(selected.size>maxPresetBytes)throw Error('Choose a gameplay JSON file under 192 KB.');
        const raw=await selected.text();
        if(!live||!file.isConnected)return;
        const parsed=parsePreset(raw,draftRace());
        const importProfiles=parsed.opponents && !same(parsed.opponents,opponents) &&
          confirm('Use the computer driver profiles in this file?\n\n'+opponentSummary(parsed.opponents).join('\n')+
            '\n\nOther seats return to Original. Choose Cancel to keep your current profiles.');
        replace(presetRules(model,parsed,values.difficulty,importProfiles?parsed.opponents:opponents));
      }catch(e){warn(e);}
      finally{file.value='';}
    };
    const add=button('New preset',()=>{
      const input=el('input');input.placeholder='Preset name';input.maxLength=40;input.required=true;
      input.setAttribute('aria-label','Preset name');input.autocomplete='off';
      const save=el('button','primary','Save preset');save.type='submit';
      form.onsubmit=e=>{
        e.preventDefault();
        try{savePreset(input.value,current());render();}catch(err){warn(err);}
      };
      form.replaceChildren(input,save,button('Cancel',()=>form.replaceChildren()));input.focus();
    });
    const download=button('Export',()=>{
      const a=el('a'),blob=new Blob([serializePreset(model,current())],{type:'application/json'});
      a.href=URL.createObjectURL(blob);a.download='family-gameplay.json';a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),60_000);
    });
    validOnly.push(add,download);
    tools.append(add,button('Import',()=>file.click()),download,file);
    try{saved=listPresets();}catch(e){warn(e);}
    function entry(name,preview,description,personal){
      const pick=button(name,()=>replace(preview(),name),'ed-load');
      const row=block('ed-entry',pick,hint(description));
      if(personal){
        const del=button('',()=>{
          const confirm=button('Delete preset',()=>{deletePreset(personal.name,personal.rules);render();},'danger');
          form.replaceChildren(el('span','','Remove “'+name+'” from this browser?'),confirm,button('Cancel',()=>form.replaceChildren()));
          confirm.focus();
        },'ed-trash');
        del.setAttribute('aria-label','Delete '+name);del.append(icon('trash'));row.append(del);
      }
      updates.push(active=>pick.setAttribute('aria-pressed',String(active===name)));
      list.append(row);
      return row;
    }
    const selection=r=>r.hiddenDrivers?' · '+selectableCount(r)+' available in Select Hero':'';
    entry('Original',()=>keepComputers(original()),'Restore the 15 built-in drivers and reset race options. Keep computer driver settings.');
    if(family){
      const names=family.rules.drivers?.map(d=>d.name).join(', ');
      const row=entry('Family',familyDraft,
        cash(family.values.startingCash)+' to start · '+(names || (family.keepDrivers?'Keep current drivers':'Built-in drivers only'))+selection(family.rules)+
        ' · Jump Jets skip up to '+family.rules.jetSkips+' checkpoints'+
        (family.rules.wheelSkills?' \u00b7 Wheeled car upgrades':''));
      row.classList.add('ed-family');
      const share=button('Save Family settings',publish,'ed-share');
      validOnly.push(share);
      const action=stale?button('Reload Family',reloadFamily,'ed-share'):share;
      const detail=hint(stale?'Family changed on another device. Reload to review the latest version.':
        published?'Saved. Choose “Use these rules” to play with this version.':
        (localServer?'Share drivers and tuning on this laptop. ':'Share drivers and tuning with approved devices. ')+
        'Wheeled car upgrades are shared. Speed, shortcuts, circuits and computer settings stay local.');
      detail.classList.add('ed-sharing');
      if(published || stale)detail.setAttribute('role','status');
      if(stale)row.firstChild.disabled=true;
      row.append(action,detail);
    }else{
      list.append(block('ed-row',hint('Family settings are unavailable.'),button('Retry',reloadFamily)));
    }
    for(const personal of saved){
      const {name,rules:r}=personal;
      const s=valuesFor(model,r);
      entry(savedLabel(name,saved),()=>keepComputers(r),cash(s.startingCash)+' to start · '+r.speed+'% speed'+
        (r.wheelSkills?' · Wheeled car upgrades':'')+
        (r.jetSkips?' · Jet-assisted ('+r.jetSkips+')':'')+
        (r.drivers?' · '+r.drivers.map(d=>d.name).join(', '):'')+selection(r),personal);
    }
    content.append(block('ed-row',title('Presets'),tools),form,list,
      hint('Presets keep your current computer driver settings. Choose “Use these rules” to play with your draft.'));
  }
  const state={index:0,angle:29};
  function garage(){
    content.append(fleetEditor({fleet,setFleet:next=>fleet=next,button,block,hint,title,choices,labeled,loadout,
      refresh,rerender:render,state,preview:art.fleet}));
  }
  const sections={Race:race,Fleet:garage,Economy:economy,Vehicles:dealer,Weapons:weapons,Drivers:drivers,Upgrades:upgrades,Difficulty:difficulty,Presets:presets};
  function render(scroll=false){
    if(!live)return;
    const top=scroll?0:content.scrollTop;
    fields.clear();updates.length=0;validOnly.length=0;notice.textContent='';
    content.replaceChildren();
    for(const b of nav.children)b.setAttribute('aria-pressed',String(b.dataset.page===page));
    sections[page]();refresh();content.scrollTop=top;
  }
  for(const [name,symbol] of Object.entries(pages)){
    const b=button(name,async()=>{
      // Stock play and the driver editor never need the private roster.
      const visit=++navigation;
      let failed=false;
      if(!family && name==='Presets'){
        status.textContent='Loading Family settings…';
        reading??=readFamily().then(receiveFamily);
        try{
          family=await reading;
          if(revision && revision!==family.revision)stale=true;
        }catch{reading=undefined;failed=true;}
        if(!live || visit!==navigation)return;
      }
      page=name;render(true);
      if(failed)warn('Could not load Family settings. Your draft is still here.');
      b.scrollIntoView({block:'nearest',inline:'nearest'});
    });
    b.prepend(icon(symbol));b.dataset.page=name;nav.append(b);
  }
  const beforeUnload=e=>{if(saving||changes()){e.preventDefault();e.returnValue=true;}};
  const foot=block('ed-footer',block('ed-feedback',status,notice),discard,use);
  body.append(nav,content,foot);
  panel.querySelector('.dialogHead').insertBefore(badge,panel.querySelector('#close'));
  render();
  window.addEventListener('beforeunload',beforeUnload);
  return {
    familyChanged(next){
      if(!live || (!family && !revision && !reading) || next===(family?.revision??revision))return;
      stale=true;
      if(page==='Presets' && !saving)render();
      warn('Family settings changed. Your draft is intact. Reload Family in Presets to review.');
    },
    canClose:()=>!saving && (!changes()||confirm(published?'Family settings are saved. Close without applying them to this game?':'Discard pending gameplay changes?')),
    dispose(){
      live=false;window.removeEventListener('beforeunload',beforeUnload);
      panel.classList.remove('editing');badge.remove();body.replaceChildren();
    }
  };
}
