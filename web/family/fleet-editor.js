import {designs,bodies,paints,stats,limits,kits,slots} from '../motorsport.js';
import {pose} from '../coachwork.js';

function element(tag,cls,text){
  const node=document.createElement(tag);
  if(cls)node.className=cls;
  if(text)node.textContent=text;
  return node;
}
function preview(car,angle=29){
  const canvas=element('canvas');
  canvas.width=canvas.height=144;
  const pixels=pose(car,angle,3);
  canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels.buffer),144,144),0,0);
  return canvas;
}
const menu=list=>list.map((name,i)=>[i,name]);
export function fleetEditor({fleet,setFleet,button,block,hint,title,choices,labeled,refresh,rerender,state}){
  const cars=fleet?.cars??[],picked=Math.min(cars.length-1,state.index);
  const root=block('ed-stack');
  function add(index){
    const draft=structuredClone(designs[index]);
    let n=2;
    while(cars.some(c=>c.name.toLowerCase()===draft.name.toLowerCase()))draft.name=designs[index].name+' '+n++;
    const seats=fleet?.seats.slice()??[0,0,0,0];
    const next=seats.indexOf(0);
    if(next!==-1)seats[next]=cars.length+1;
    state.index=cars.length;
    setFleet({cars:[...cars,draft],seats});
    rerender();
  }
  const picker=block('fleet-starters');
  designs.forEach((car,i)=>{
    const b=button('',()=>add(i),'fleet-add');
    b.setAttribute('aria-label','Add '+car.name);
    b.append(preview(car),block('fleet-label',element('b','',car.name),element('small','',bodies[i])),element('span','','+'));
    b.disabled=cars.length>=8;
    picker.append(b);
  });
  root.append(title('Build a vehicle'),picker);
  if(!cars.length){
    root.append(hint('Start with a design above. Each player can race a custom body or keep the dealer car. The chassis you buy sets the price and available upgrades.'),
      hint('Customize handling, armor, paint and three equipment slots. Save your fleet in Presets.'));
    return root;
  }
  const car=cars[picked];
  const names=()=>cars.map(c=>c.name||'Untitled');
  const seatOptions=block('fleet-assign');
  const selectors=fleet.seats.map((value,i)=>{
    const label='P'+(i+1)+' vehicle';
    const s=choices(label,menu(['Dealer car',...names()]),value,id=>{fleet.seats[i]=id;refresh();});
    seatOptions.append(labeled('P'+(i+1),s));return s;
  });
  root.append(seatOptions);
  const choose=choices('Edit vehicle',menu(names()),picked,i=>{state.index=i;rerender();});
  const remove=button('Remove',()=>{
    if(!confirm('Remove '+car.name+' from this draft and return its drivers to dealer cars?'))return;
    cars.splice(picked,1);
    fleet.seats=fleet.seats.map(id=>id===picked+1?0:id>picked+1?id-1:id);
    state.index=Math.max(0,picked-1);
    if(!cars.length)setFleet(undefined);
    rerender();
  },'ed-reset');
  const name=element('input');name.type='text';name.maxLength=20;name.value=car.name;
  name.setAttribute('aria-label','Vehicle name');
  name.oninput=()=>{
    car.name=name.value;
    choose.options[picked].textContent=car.name||'Untitled';
    for(const s of selectors)s.options[picked+1].textContent=choose.options[picked].textContent;
    refresh();
  };
  const stage=block('fleet-body');
  function draw(){
    stage.replaceChildren(preview(car,state.angle));
    stage.firstChild.setAttribute('aria-label',paints[car.color]+' '+bodies[car.body]);
  }
  draw();
  const turn=button('Rotate',()=>{state.angle=(state.angle+4)%32;draw();},'ed-reset');
  const body=choices('Body',menu(bodies),car.body,i=>{car.body=i;draw();refresh();});
  const color=choices('Paint',menu(paints),car.color,i=>{car.color=i;draw();refresh();});
  const showroom=block('ed-stack',block('ed-row',choose,remove),block('fleet-stage',stage,turn),
    labeled('Name',name),labeled('Body',body),labeled('Paint',color));
  const tune=block('ed-stack',title('Performance'));
  const table=block('fleet-tune',element('b','','Attribute'),element('b','','Base'),element('b','','Gain'),element('b','','Max'));
  stats.forEach((label,i)=>{
    const total=element('output');
    const update=()=>{total.textContent=Math.min(i===0?48:Infinity,car.stats[i]+car.gains[i]);};
    table.append(element('span','',label));
    for(const gain of [false,true]){
      const row=gain?car.gains:car.stats;
      const input=element('input');input.type='number';input.inputMode='numeric';
      input.min=gain?0:limits[i][0];input.max=limits[i][gain?2:1];input.value=row[i];
      input.setAttribute('aria-label',label+(gain?' gain':' base'));
      input.oninput=()=>{row[i]=input.value===''?null:Number(input.value);input.setAttribute('aria-invalid',String(!input.value||!input.validity.valid));update();refresh();};
      table.append(input);
    }
    update();table.append(total);
  });
  tune.append(table,hint('Gain is the total increase across three upgrade levels, before driver bonuses. Speed tops out at 48 and armor at 12.'));
  root.append(block('ed-split',showroom,tune),title('Equipment'),
    block('fleet-kit',...slots.map((options,i)=>{
      const label=['Y · Front','A · Rear','X · Boost'][i];
      return labeled(label,choices(label,options.map(id=>[id,kits[id]]),car.equipment[i],n=>{car.equipment[i]=n;refresh();}));
    })),
    hint('Buy a chassis and upgrade it at the regular shop. Custom designs keep their performance and equipment when the chassis changes. Unused seats stay computer controlled.'));
  return root;
}
