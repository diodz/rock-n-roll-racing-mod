import {createCreator,bonusHint} from '/creator.js';
import {validateDrivers,fieldUnit} from '/characters.js';

const pages={economy:['Economy','economy'],vehicles:['Vehicles','vehicles'],upgrades:['Upgrades','upgrades'],
  drivers:['Drivers','characters'],difficulty:['Difficulty','tuning']};
const labels={topSpeed:'Top speed',acceleration:'Acceleration',tireGrip:'Tire grip',cornering:'Cornering',jump:'Jump',health:'Health'};
const effects={Engine:['topSpeed','acceleration'],Tires:['tireGrip','cornering'],Armor:['health'],Suspension:['jump']};
const equipment=['bearClaw','plasma','slipsauce','missile','beam','scatterpack','nitro','jets'];
const slots=[5,3,4,2,1,0,7,6];
const data=new Map();
const image=(id,mode='preview')=>{
  const img=el('img');img.alt='';img.src='/file/'+id+'/'+mode;return img;
};
const vehicle=i=>image('car-'+i,'paint'+[0,2,3,4,0][i]);
const face=i=>image('hero-'+i,data.get('hero-'+i).edited?'edit':'preview');
const part=id=>'part-'+id.toString(16);
const text=id=>data.get(id).name;
const section=$('body');
let page='vehicles',model=2,driver=0,group='Engine';
let schema,original,applied,draft,revision,keys,saving=false;
let roster=[],appliedRoster=[];
const controls=new Map();
const sameRoster=(a,b)=>a.length===b.length && a.every((d,i)=>
  d.name===b[i].name && d.planet===b[i].planet && d.role===b[i].role && d.ability===b[i].ability &&
  d.portrait===b[i].portrait && d.hd===b[i].hd && d.voice===b[i].voice && d.bonus.every((v,k)=>v===b[i].bonus[k]));
const differences=(a,b,first,second)=>keys.filter(k=>a[k]!==b[k]).length+Number(!sameRoster(first,second));
const pending=()=>differences(draft,applied,roster,appliedRoster);
const dirty=()=>draft && pending()>0;
const payload=(values,drivers)=>drivers.length?{values,drivers}:{values};
const preset=()=>({version:1,...payload(draft,roster)});
// Older libraries can contain a personal preset called Family. Keep the
// stored key for deletion and distinguish it from the new built-in button.
function* presets(){
  const team=schema.saved['Family Team'];
  yield ['Original',schema.presets.Original,[]];
  yield ['Family',schema.presets.Family,team?.drivers];
  for(const [name,item] of Object.entries(schema.saved)){
    if(name==='Family Team' && item.drivers?.length &&
       keys.every(k=>k==='difficulty'||item.values[k]===schema.presets.Family[k]))continue;
    let label=name;
    if(name.toLowerCase()==='family'){
      label=name+' (saved)';
      for(let i=2;Object.hasOwn(schema.saved,label);i++)label=name+' (saved '+i+')';
    }
    yield [label,item.values??item,item.drivers??[],name];
  }
}
// Original is the full reset. Named presets, including older saved ones,
// leave the current computer driver setting alone.
const presetValues=(name,values,current)=>name==='Original'?values:{...values,difficulty:current.difficulty};
function matched(values){
  for(const [label,v,drivers] of presets())
    if(!differences(values,presetValues(label,v,values),roster,drivers??roster))return label;
}
const hint=s=>el('p',s,'hint');
const title=s=>el('h2',s);
const dollars=n=>n==null?'—':'$'+fmt(n);
const copy=values=>Object.fromEntries(keys.map(k=>[k,values[k]]));
const invalid=(key,v)=>{
  const [lo,hi,step]=schema.bounds[key];
  return !Number.isInteger(v)||v<lo||v>hi||v%step!==0;
};

function validation(v,drivers=roster){
  try{validateDrivers(drivers);}catch(e){return e.message;}
  const key=keys.find(k=>invalid(k,v[k]));
  if(key){
    const [lo,hi,step]=schema.bounds[key],format=step===1000?dollars:fmt;
    const name=controls.get(key)?.input.getAttribute('aria-label')||fieldLabel(key);
    const unit=fieldUnit(key);
    if(unit>1)return name+' needs a value from '+lo/unit+' to '+hi/unit+' in steps of '+step/unit+'.';
    return name+' needs a value from '+format(lo)+' to '+format(hi)+(step>1?' in steps of '+format(step):'')+'.';
  }
  if(v.startingCash<Math.min(v['car.2.price'],v['car.3.price'],v['car.4.price']))
    return 'Starting cash must cover at least one car on Chem VI. Adjust Economy or Vehicles.';
  for(const [type,stats] of Object.entries(effects))for(const stat of stats)for(let i=1;i<=3;i++)
    if(v['upgrade.'+stat+'.'+i]<v['upgrade.'+stat+'.'+(i-1)])
      return type+' level '+i+' cannot lower '+labels[stat].toLowerCase()+'. Check Upgrades.';
  return '';
}

function fieldLabel(key){
  const [section,id,stat]=key.split('.');
  if(section==='car')return text('car-'+id)+' '+(labels[stat]||stat)+' in Vehicles';
  if(section==='driver')return text('hero-'+id)+' '+labels[stat]+' in Drivers';
  if(section==='points')return schema.planets[stat]+' points in Difficulty';
  if(section==='price'||section==='upgrade')return (labels[id]||id)+(stat?' level '+stat:'')+' in Upgrades';
  if(section==='prize')return 'Place '+id+' reward in Economy';
  return section==='startingCash'?'Starting cash in Economy':'Computer drivers in Difficulty';
}

function refresh(){
  const diff=pending(),error=validation(draft),selected=matched(draft);
  $('active').textContent=diff?(selected?'Preview · '+selected:'Custom preview'):
    selected==='Original'?'Original settings':selected?'Active · '+selected:'Custom settings';
  $('status').textContent=error||(diff?diff+' pending change'+(diff>1?'s':''):'No unsaved changes');
  $('status').classList.toggle('invalid',!!error);
  $('apply').disabled=!!error||!diff||saving;
  $('discard').disabled=!diff||saving;
  $('family').disabled=$('play').disabled=saving||!!error;
  $('play').title=diff?'Apply changes and start the game':'Start the game with the applied settings';
  $('new').disabled=$('export').disabled=saving||!!error;
  for(const b of $('presets').querySelectorAll('[data-preset]'))
    b.classList.toggle('loaded',b.dataset.preset===selected);
  for(const [key,c] of controls){
    c.wrap.classList.toggle('changed',draft[key]!==original[key]);
    c.input.setAttribute('aria-invalid',String(invalid(key,draft[key])));
    if(c.display)c.display.textContent=dollars(draft[key]);
    if(c.range){
      const lo=+c.range.min,hi=+c.range.max;
      c.range.value=c.input.value||lo;
      c.range.style.setProperty('--fill',100*(c.range.value-lo)/(hi-lo)+'%');
    }
  }
  if($('balance')){
    const price=draft['car.'+model+'.price'],left=draft.startingCash-price;
    $('balance').textContent=price==null||draft.startingCash==null?'Enter a price and starting cash to compare.':
      !schema.availability[model].includes(schema.planets[0])?'Available later in the career.':
      left>=0?dollars(left)+' left after purchase':dollars(-left)+' more needed';
  }
  if($('speedHint')){
    const best=Math.max(...Array.from({length:15},(_,i)=>draft['driver.'+i+'.topSpeed']),...roster.map(d=>d.bonus[0]));
    const cap=draft['car.'+model+'.topSpeed']+draft['upgrade.topSpeed.3']+best;
    $('speedHint').textContent=cap>48?'Top speed caps at 48, including engine and driver bonuses.':'Base values apply before upgrades and driver bonuses.';
  }
}

function number(key,label,{slider=false,short=label}={}){
  const unit=fieldUnit(key),[lo,hi,step]=schema.bounds[key].map(n=>n/unit),cash=step===1000;
  const wrap=el('div',undefined,'field'+(slider?' slider':'')+(cash?' cash':''));
  const input=el('input'),id='field-'+key;
  input.id=id;input.type='number';input.inputMode=unit>1?'decimal':'numeric';input.setAttribute('aria-label',label);
  input.min=lo;input.max=hi;input.step=step;input.value=draft[key]==null?'':draft[key]/unit;
  input.title=label+' · '+(cash?dollars:fmt)(lo)+' – '+(cash?dollars:fmt)(hi)+' · Original '+(cash?dollars:fmt)(original[key]/unit);
  if(short){const name=el('label',short);name.htmlFor=id;wrap.append(name);}
  let range;
  if(slider){
    range=el('input');range.type='range';range.min=lo;range.max=hi;range.step=step;
    range.setAttribute('aria-label',label+' slider');
    range.oninput=()=>{input.value=range.value;input.oninput();};wrap.append(range);
  }
  const box=el('div',undefined,'number');
  let display;
  if(cash){
    display=el('span','','formatted');display.setAttribute('aria-hidden','true');
    box.append(el('span','$'),display);
  }else if(key.startsWith('driver.')){
    const plus=el('span','+');plus.setAttribute('aria-hidden','true');
    wrap.classList.add('bonus');box.append(plus);
  }
  box.append(input);wrap.append(box);
  input.oninput=()=>{draft[key]=input.value===''?null:input.valueAsNumber*unit;refresh();};
  controls.set(key,{wrap,input,range,display});
  return wrap;
}

function reset(titleText,test){
  const line=el('div',undefined,'subhead');
  const b=button('Reset',()=>{
    for(const key of keys)if(test(key))draft[key]=original[key];
    render(false);
  },'restore','control');
  b.title='Restore original values for '+titleText;
  line.append(title(titleText),b);return line;
}

function tiles(ids,pick,current,renderImage,cls){
  const row=el('div',undefined,'picks '+cls);
  ids.forEach((id,i)=>{
    const b=button('',()=>{
      pick(i);render(false);
      section.querySelector('.pick[aria-pressed=true]').focus({preventScroll:true});
    },null,'pick');
    const art=el('div',undefined,'art');art.append(renderImage(i));
    b.setAttribute('aria-pressed',String(i===current));
    b.append(art,el('span',text(id)));row.append(b);
  });
  section.append(row);
  if(row.scrollWidth>row.clientWidth){
    const selected=row.children[current].getBoundingClientRect();
    row.scrollLeft=selected.left-row.getBoundingClientRect().left-(row.clientWidth-selected.width)/2;
  }
}

function vehicles(){
  tiles(Array.from({length:5},(_,i)=>'car-'+i),i=>model=i,model,vehicle,'cars');
  const split=el('div',undefined,'split'),left=el('div'),right=el('div'),stage=el('div',undefined,'stage');
  const prefix='car.'+model+'.';
  stage.append(vehicle(model));
  left.append(stage,title(text('car-'+model)),hint('Available on '+new Intl.ListFormat('en').format(schema.availability[model])),
    number(prefix+'price','Dealer price'));
  right.append(reset('Base performance',k=>k.startsWith(prefix)));
  for(const stat of ['topSpeed','acceleration','tireGrip','cornering','jump'])
    right.append(number(prefix+stat,labels[stat],{slider:true}));
  const tip=hint('');tip.id='speedHint';right.append(tip);
  split.append(left,right);section.append(split);
}

function drivers(){
  section.append(createCreator({drivers:roster,planets:schema.planets,changed:refresh}));
  tiles(Array.from({length:15},(_,i)=>'hero-'+i),i=>driver=i,driver,face,'heroes');
  const prefix='driver.'+driver+'.',split=el('div',undefined,'split'),left=el('div'),right=el('div');
  const stage=el('div',undefined,'stage portrait');stage.append(face(driver));
  const a=data.get('hero-'+driver);
  left.append(stage,title(a.name),hint([a.details.role,a.details.homePlanet].filter(Boolean).join(' · ')));
  right.append(reset('Driver bonuses',k=>k.startsWith(prefix)));
  for(const stat of ['topSpeed','acceleration','cornering','jump'])
    right.append(number(prefix+stat,labels[stat],{slider:true}));
  right.append(hint(bonusHint),hint('Top speed caps at 48. Cornering helps you hold a turn. Jump reduces bounce and speed loss on hard landings.'));
  split.append(left,right);section.append(split);
}

function economy(){
  const split=el('div',undefined,'split economy'),left=el('div'),right=el('div');
  left.append(reset('New career',k=>k==='startingCash'),number('startingCash','Starting cash'),
    hint('Each driver starts with this amount. Cash and prices change in $1,000 steps.'));
  const stage=el('div',undefined,'stage');stage.append(vehicle(model));left.append(stage);
  const choices=el('select');choices.setAttribute('aria-label','Compare a car');
  for(let i=0;i<5;i++)choices.add(new Option(text('car-'+i)+' · '+dollars(draft['car.'+i+'.price']),i));
  choices.value=model;choices.onchange=()=>{model=+choices.value;render(false);};
  const balance=hint('');balance.id='balance';left.append(choices,balance);
  right.append(reset('Race rewards',k=>k.startsWith('prize.')));
  ['1st place','2nd place','3rd place','4th place'].forEach((label,i)=>right.append(number('prize.'+(i+1),label)));
  right.append(hint('Each finish pays the same amount on every planet. Fourth place receives cash without a podium card. Race points stay the same.'));
  split.append(left,right);section.append(split);
}

function upgrades(){
  const nav=el('div',undefined,'tabs');
  for(const name of [...Object.keys(effects),'Equipment']){
    const b=button(name,()=>{group=name;render(false);});
    b.setAttribute('aria-pressed',String(name===group));nav.append(b);
  }
  section.append(nav);
  if(group==='Equipment'){
    section.append(reset('Equipment prices',key=>equipment.some(e=>key==='price.'+e)));
    const cells=el('div',undefined,'equipment');
    equipment.forEach((key,i)=>{
      const id=part(0x34+slots[i]),row=el('div',undefined,'piece');
      row.append(image(id),number('price.'+key,text(id)));cells.append(row);
    });
    section.append(cells,hint('Each price is the cost of one additional charge, in $1,000 steps.'));return;
  }
  const stats=effects[group],price='price.'+group.toLowerCase()+'.';
  section.append(reset(group+' upgrades',key=>key.startsWith(price)||stats.some(s=>key.startsWith('upgrade.'+s+'.'))));
  const table=el('div',undefined,'upgrades');
  for(let i=0;i<4;i++){
    const id=[...data.values()].find(a=>a.id.startsWith('part-')&&a.details.kind===group&&a.details.level===i).id;
    const row=el('div',undefined,'level'),name=el('div',undefined,'part');
    const copy=el('div');copy.append(el('small',i?'Level '+i:'Standard'),el('strong',text(id)));
    name.append(image(id),copy);row.append(name);
    const fields=el('div',undefined,'specs');
    if(i)fields.append(number(price+i,group+' level '+i+' price',{short:'Price'}));
    else fields.append(el('span','Included','included'));
    for(const stat of stats) {
      const label=(stat==='health'?'':'+ ')+labels[stat];
      const key='upgrade.'+stat+'.'+i;
      if(!i&&stat!=='health')fields.append(el('span','Base','included'));
      else fields.append(number(key,group+' level '+i+' '+labels[stat],{short:label}));
    }
    row.append(fields);table.append(row);
  }
  section.append(table,hint(group==='Armor'?'Health is the car’s total at each armor level. Higher levels must keep or increase health.':
    'Bonuses are totals above the base car at each level. They must stay the same or increase as you upgrade.'));
}

function difficulty(){
  const rivals=el('div',undefined,'opponents'),select=el('select');select.setAttribute('aria-label','Computer drivers');
  ['Match game difficulty','Rookie','Veteran','Warrior'].forEach((name,i)=>select.add(new Option(name,i)));
  select.value=draft.difficulty;
  select.onchange=()=>{draft.difficulty=+select.value;refresh();};
  rivals.append(title('Computer drivers'),select);
  section.append(rivals,hint('By default, computer drivers follow the difficulty you choose in the game. Presets keep this selection. Original resets it. A manual override only affects rivals. Four human drivers leave no computer cars.'),
    reset('Qualifying points',k=>k.startsWith('points.')));
  const table=el('div',undefined,'targets');
  schema.planets.forEach((name,i)=>{
    const row=el('div',undefined,'world'),info=el('div',undefined,'part');
    info.append(image('scene-6e','paint'+i),el('strong',name));
    row.append(info,number('points.solo.'+i,name+' solo points',{short:'Solo'}),
      number('points.multi.'+i,name+' multiplayer points',{short:'2–4 players'}));table.append(row);
  });
  section.append(table,hint('Set division targets in 100-point steps. A win earns 400 points. In a three or four-player career, one qualifying driver advances the group.'));
}

function showNav(open){
  $('tuning').classList.toggle('open',open);$('toggle').setAttribute('aria-expanded',String(open));
}
function render(scroll=true){
  if(scroll)$('canvas').scrollTop=0;
  $('title').textContent=pages[page][0];controls.clear();section.replaceChildren();
  for(const b of $('sections').children)b.classList.toggle('active',b.dataset.page===page);
  ({economy,vehicles,upgrades,drivers,difficulty})[page]();
  refresh();
}

function dialog(question,message,action,callback,input=false){
  $('question').textContent=question;$('explain').textContent=message;
  const field=$('presetName'),site=input==='site';
  field.hidden=!input;field.required=!!input;
  field.maxLength=site?255:40;
  field.placeholder=site?'https://race.example.org/':'Preset name';
  field.setAttribute('aria-label',site?'Family site address':'Preset name');
  field.value=site?localStorage.getItem('rnr-family-site')||'http://127.0.0.1:8096/':'';
  $('problem').textContent='';$('confirm').textContent=action;
  $('prompt').onsubmit=async event=>{
    event.preventDefault();$('confirm').disabled=true;
    try{await callback($('presetName').value.trim());$('dialog').close();}
    catch(e){$('problem').textContent=e.message;}
    finally{$('confirm').disabled=false;}
  };
  $('dialog').showModal();if(input)$('presetName').focus();
}
function loadPreset(values,name,drivers){
  const replace=()=>{
    draft=copy(values);roster=structuredClone(drivers);showNav(false);render();
    notify(dirty()?name+' loaded. Apply changes to use it in the game.':name+' is already active.');
  };
  if(roster.length&&!sameRoster(roster,drivers))
    dialog('Load '+name+'?','This replaces your current custom drivers and any pending changes. Save a preset first to keep them.','Load preset',replace);
  else if(dirty()&&differences(values,draft,drivers,roster))dialog('Load '+name+'?','This will discard the pending changes.','Load preset',replace);
  else replace();
}
function listPresets(){
  $('presets').replaceChildren();
  const earlier=el('details');
  earlier.append(el('summary','Earlier teams'));
  for(const [label,values,drivers,name] of presets()){
    const row=el('div',undefined,'preset');
    // Without an installed team, Family changes only tuning and keeps
    // custom drivers created since this list was drawn.
    const b=button('',()=>loadPreset(presetValues(label,values,draft),label,drivers??roster),'bookmark');
    b.dataset.preset=label;b.append(el('strong',label));b.title=label;row.append(b);
    if(name){
      const del=button('',()=>dialog('Delete preset?','Remove “'+label+'” from this laptop? Applied settings and game saves will stay in place.','Delete',async()=>{
        const res=await request('/gameplay/delete',JSON.stringify({name,...payload(values,drivers)}));
        schema.saved=res.saved;listPresets();refresh();
      }),'trash','icon');
      del.setAttribute('aria-label','Delete '+label);row.append(del);
    }
    if(name?.startsWith('Family Team - '))earlier.append(row);
    else $('presets').append(row);
  }
  if(earlier.childElementCount>1)$('presets').append(earlier);
}
async function apply(){
  if(!dirty()||saving||validation(draft))return;
  saving=true;refresh();$('editor').inert=true;
  try{
    const next=structuredClone(payload(draft,roster));
    const res=await request('/gameplay/apply',JSON.stringify({...next,revision}));
    applied=next.values;appliedRoster=next.drivers??[];revision=res.revision;
    notify(differences(applied,original,appliedRoster,[])?'Applied. Play with mods to start with these settings.':'Original gameplay restored. Other asset edits are unchanged.');
  }catch(e){notify(e.message,true);}
  finally{saving=false;$('editor').inert=false;refresh();}
}

async function init(){
  const [settings,library]=await Promise.all([request('/gameplay'),request('/catalog')]);
  schema=settings;token=settings.token;keys=Object.keys(schema.bounds);
  // An explorer already running during the update can still serve the old key.
  schema.presets.Family??=schema.presets['Family night'];
  revision=schema.revision;original=schema.presets.Original;draft=copy(schema.values);applied=copy(draft);
  appliedRoster=validateDrivers(schema.drivers??[]);roster=structuredClone(appliedRoster);
  for(const a of library.items)data.set(a.id,{...a,edited:library.modified.includes(a.id)});
  for(const [id,[name,symbol]] of Object.entries(pages)){
    const b=button(name,()=>{page=id;showNav(false);render();},symbol);b.dataset.page=id;$('sections').append(b);
  }
  $('new').onclick=()=>dialog('New preset','Save a copy of these gameplay settings on this laptop. Apply changes separately to use them in the game.','Save preset',async name=>{
    const res=await request('/gameplay/save',JSON.stringify({name,...payload(draft,roster)}));
    schema.saved=res.saved;listPresets();refresh();notify('Preset saved.');
  },true);
  $('import').disabled=false;$('import').onclick=()=>$('source').click();
  $('source').onchange=async()=>{
    const file=$('source').files[0];$('source').value='';if(!file)return;
    try{
      if(file.size>192*1024)throw Error('Choose a gameplay JSON file up to 192 KiB.');
      const preset=JSON.parse(await file.text());
      if(!preset||preset.version!==1||typeof preset.values!=='object'||!preset.values||
         Object.keys(preset.values).length!==keys.length)throw Error('Choose a gameplay preset exported by this editor.');
      const drivers=validateDrivers(Object.hasOwn(preset,'drivers')?preset.drivers:[]);
      const error=validation(preset.values,drivers);if(error)throw Error(error);
      loadPreset({...preset.values,difficulty:draft.difficulty},file.name,drivers);
    }catch(e){notify(e.message,true);}
  };
  $('export').onclick=()=>{
    const blob=new Blob([JSON.stringify(preset(),null,2)],{type:'application/json'});
    const a=document.createElement('a');a.download='rnr-gameplay.json';a.href=URL.createObjectURL(blob);a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),10000);
  };
  $('toggle').onclick=()=>showNav(!$('tuning').classList.contains('open'));
  $('canvas').addEventListener('click',()=>showNav(false));
  document.addEventListener('keydown',e=>{if(e.key==='Escape')showNav(false);});
  $('cancel').onclick=$('back').onclick=()=>$('dialog').close();
  $('discard').onclick=()=>{draft=copy(applied);roster=structuredClone(appliedRoster);render(false);};
  $('apply').onclick=apply;
  const familySite=value=>{
    const page=new URL(value);
    if((page.protocol!=='https:' && page.origin!=='http://127.0.0.1:8096') ||
       page.username||page.password||page.pathname!=='/'||page.search||page.hash)
      throw Error('Enter the main HTTPS address without an invitation, or http://127.0.0.1:8096/ for a local test.');
    return page;
  };
  $('familySite').onclick=()=>dialog('Family site address',
    'Play online opens your gameplay settings at this address. Use only your own family site. For a local test use http://127.0.0.1:8096/.',
    'Save address',value=>localStorage.setItem('rnr-family-site',familySite(value).href),'site');
  $('family').onclick=()=>{
    let page;
    try{page=familySite(localStorage.getItem('rnr-family-site')||'http://127.0.0.1:8096/');}
    catch(e){notify(e.message);return;}
    // Literal '+' and '/' are safe in our fragment (decoded with decodeURIComponent).
    // Keeping them avoids tripling the size of high-contrast portraits and audio.
    page.hash='preset='+encodeURIComponent(JSON.stringify(preset())).replaceAll('%2B','+').replaceAll('%2F','/');
    const open=()=>{
      window.open(page.href,'_blank','noopener,noreferrer');
      notify(page.protocol==='https:'?'Opening your family site with this draft.':'If the site is unavailable, start Play family.cmd. The gameplay settings travel with this session.');
    };
    if(roster.length)dialog('Open family site?','Your draft includes custom driver names, portraits and recordings. Only continue if you trust '+page.origin+'.','Play online',open);
    else open();
  };
  $('play').onclick=()=>{
    if(dirty())dialog('Apply and play?','Apply the pending changes to the local pack and open a new game. Each different pack has its own saves.','Apply and play',async()=>{
      await apply();if(!dirty())await play(revision);
    });
    else play(revision);
  };
  window.addEventListener('beforeunload',e=>{if(dirty()){e.preventDefault();e.returnValue=true;}});
  window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
  listPresets();render();
}
init().catch(e=>{section.textContent='Cannot open gameplay settings. '+e.message;notify(e.message,true);});
