import {musicPlayer,originals,endpoint} from './music-player.js';

const duration=s=>Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0');
const node=(tag,text,cls)=>{
  const el=document.createElement(tag);
  if(text!=null)el.textContent=text;
  if(cls)el.className=cls;
  return el;
};
function button(text,action,cls){
  const b=node('button',text,cls);
  b.onclick=action;
  return b;
}
async function request(path='',options){
  const r=await fetch(endpoint+path,options), data=await r.json();
  if(!r.ok)throw Error(data.error||'Library unavailable.');
  return data.songs;
}
function upload(file,progress){
  return new Promise((resolve,reject)=>{
    if(!/\.mp3$/i.test(file.name) || file.size>25*1024*1024 || !file.size)
      return reject(Error('Choose a nonempty MP3 up to 25 MB.'));
    const xhr=new XMLHttpRequest();
    xhr.open('POST',endpoint);
    xhr.responseType='json';
    xhr.setRequestHeader('Content-Type','audio/mpeg');
    xhr.setRequestHeader('X-Song-Title',encodeURIComponent(file.name.replace(/\.mp3$/i,'').slice(0,100)));
    xhr.upload.onprogress=e=>progress.value=e.loaded/file.size;
    xhr.onload=()=>xhr.response?.songs?resolve(xhr.response.songs):reject(Error(xhr.response?.error||'Could not save song.'));
    xhr.onerror=()=>reject(Error('Upload interrupted.'));
    xhr.send(file);
  });
}

// Manual selections may repeat, but each played upload counts toward the
// current cycle. A new cycle avoids the last track when there is a choice.
export function shuffleBag(random=Math.random){
  const played=new Set();
  let last;
  return {
    played(id){played.add(id);last=id;},
    draw(list){
      if(!list.length)return null;
      let choices=list.filter(s=>!played.has(s.id));
      if(!choices.length){
        played.clear();
        choices=list.length>1?list.filter(s=>s.id!==last):list;
      }
      return choices[Math.floor(random()*choices.length)].id;
    }
  };
}

export function createSoundtrack(options){
  const {stage,session,net,error}=options;
  const player=musicPlayer(options), bag=shuffleBag();
  const box=node('aside',null,'jukebox');
  box.hidden=true;box.setAttribute('aria-label','Next race music');stage.append(box);
  let volume=Number(localStorage.getItem('family-song-volume')??100);
  player.volume(volume/100);
  let original=localStorage.getItem('family-original')==='1';
  let list=[],songs=[],view={},round,room,epoch,active=false,manual=null,next=null,current=null;
  let garage=false;
  let preview,open=false,opened,focus=0,held=0,guard=0,refreshId=0,pending;
  let dismissTimer;
  function cancelDismiss(){
    clearTimeout(dismissTimer);
    dismissTimer=undefined;
  }
  function dismiss(){open=false;draw();}
  // Only the automatic opening times out. Keep browsing and manual reopens untimed.
  for(const event of ['pointerdown','wheel','focusin'])
    box.addEventListener(event,cancelDismiss,{passive:true});
  box.addEventListener('pointermove',e=>{
    if(e.movementX || e.movementY)cancelDismiss();
  });
  const owner=()=>!net.room || session.leader;
  const find=id=>songs.find(s=>s.id===id);
  const mask=()=>1<<(view.winner-1);
  const mine=()=>!!view.winner && (!net.room || !!(session.me?.mask&mask()));
  const ready=()=>garage && view.scene>=3 && !!view.winner && !!view.grid;
  const send=(data,to)=>session.send({type:'song',epoch:session.id,grid:view.grid,...data},to);
  function announce(){
    if(session.leader && session.phase==='playing')
      send({action:'state',live:view.scene===1,id:view.scene===1?current:next,manual:!!manual});
  }
  function setNext(){
    if(!owner() || view.scene===1)return;
    if(!find(manual))manual=null;
    next=original || !list.length?null:manual || (list.some(s=>s.id===next)?next:bag.draw(list));
    player.prepare(find(next));
    announce();draw();
  }
  function update(items){
    list=items.filter(s=>s.enabled);songs=[...list,...originals];
    if(owner())setNext();
    else{
      player.prepare(find(view.scene===1?current:next));
      draw();
    }
  }
  async function refresh(){
    const id=++refreshId;
    try{
      const items=await request();
      if(id===refreshId)update(items);
    }catch{
      if(id===refreshId && view.scene!==1)update([]);
    }
  }
  function apply(d){
    if(d.live!==(view.scene===1) || d.grid!==view.grid)return;
    if(d.live)current=d.id;
    else{next=d.id;manual=d.manual?d.id:null;}
    if(d.id && !find(d.id))void refresh();
    else player.prepare(find(d.id));
    draw();
  }
  session.music=(peer,d)=>{
    if(session.leader){
      if(d.action==='sync'){announce();return;}
      if(d.action!=='pick' || view.grid!==d.grid || !ready() || !(peer.mask&mask()) ||
        original || !list.length || !find(d.id))return;
      manual=d.id;setNext();
    }else if(peer.id===net.room.leader && d.action==='state' && typeof d.live==='boolean' &&
      Number.isInteger(d.grid) && (d.id===null || typeof d.id==='string' && d.id.length<=40)){
      if(d.grid===view.grid && d.live===(view.scene===1))apply(d);
      else pending=d; // leader can be a few frames ahead
    }
  };
  function pick(id){
    if(!ready() || !mine() || !find(id))return;
    open=false;
    if(owner()){manual=id;setNext();}
    else{send({action:'pick',id},net.room.leader);draw();}
  }
  function highlight(){
    const rows=box.querySelectorAll('.song-option');
    rows.forEach((b,i)=>b.classList.toggle('cursor',i===focus));
    rows[focus]?.scrollIntoView({block:'nearest'});
  }
  function draw(){
    if(!open)cancelDismiss();
    box.hidden=true;
    if(!active || !ready() || !next || !list.length || !find(next))return;
    box.hidden=false;box.replaceChildren();
    const label='P'+view.winner+' · '+(manual?find(next).title:'Shuffle');
    if(!mine()){box.append(node('span','Next ♫  '+label));return;}
    if(view.scene===3 && opened!==view.grid){
      opened=view.grid;open=true;focus=Math.max(0,songs.indexOf(find(next)));
      cancelDismiss();
      dismissTimer=setTimeout(dismiss,5000);
    }
    if(!open){
      box.append(button('♫  '+label+'  ·  Change',()=>{open=true;draw();}));
      return;
    }
    const top=node('div',null,'row');
    top.append(node('b','P'+view.winner+'  /  Next song'),button('Dismiss',dismiss));
    const scroll=node('div',null,'song-options');
    for(const s of songs){
      const b=button('',()=>pick(s.id),'song-option');
      b.append(node('span',s.title),node('small',s.bank?'SNES':duration(s.duration)));
      b.setAttribute('aria-pressed',String(manual===s.id));
      scroll.append(b);
    }
    box.append(top,scroll,node('small','↑ ↓  Choose   ·   A  Pick   ·   B  Dismiss   ·   LB  Reopen'));
    focus=Math.min(focus,songs.length-1);
    highlight();
  }
  function input(seat,bits){
    if(seat+1!==view.winner || !mine())return bits;
    const edge=bits&~held;held=bits;guard&=bits;
    if(box.hidden)return bits&~guard;
    if(!open && (edge&32)){open=true;draw();}
    if(open){
      guard=bits;
      if(edge&3072){
        cancelDismiss();
        focus=(focus+(edge&2048?-1:1)+songs.length)%songs.length;highlight();
      }
      if(edge&32768)pick(songs[focus].id);
      else if(edge&128)dismiss();
      return 0;
    }
    return bits&~guard;
  }
  function frame(d){
    const fresh=room!==net.room?.id || epoch!==session.id;
    if(room!==net.room?.id){
      room=net.room?.id;round=undefined;current=next=manual=opened=null;
      pending=null;garage=false;
      player.dispose();open=false;
    }
    epoch=session.id;
    const changed=fresh || view.scene!==d.scene || view.grid!==d.grid || view.winner!==d.winner;
    const previous=view;view=d;
    if(d.scene===3)garage=true;
    if(d.scene<=2)garage=false;
    if(d.scene===1 && round!==d.grid){
      round=d.grid;open=false;held=guard=0;
      current=next;
      if(owner() && list.some(s=>s.id===current))bag.played(current);
      next=manual=null;
      player.prepare(find(current));
    }
    player.frame(d);
    if(!changed)return;
    if(!d.scene){open=false;opened=null;manual=null;round=undefined;}
    if(d.scene===3 && previous.scene!==3 && !fresh)void refresh();
    if(d.scene!==1 && (previous.scene===1 || fresh)){
      current=null;setNext();
      void refresh();
    }
    if(fresh && d.scene===1){
      void refresh().then(()=>{
        if(!owner() || view.scene!==1 || current || original || !list.length)return;
        current=bag.draw(list);bag.played(current);player.prepare(find(current));announce();
      });
    }
    if(owner())announce();
    else{
      if(pending?.grid===d.grid && pending.live===(d.scene===1)){apply(pending);pending=null;}
      send({action:'sync'},net.room.leader);
    }
    draw();
  }
  function settings(body){
    const slider=node('input');slider.type='range';slider.min=0;slider.max=100;slider.value=volume;
    const text=node('span','Race music · '+volume+'%');
    slider.oninput=()=>{
      volume=Number(slider.value);player.volume(volume/100);
      localStorage.setItem('family-song-volume',volume);
      text.textContent='Race music · '+volume+'%';
    };
    const row=node('label');row.append(text,slider);body.append(row);
    if(!owner())return;
    const mode=node('select');mode.setAttribute('aria-label','Soundtrack');
    mode.add(new Option('Family shuffle','family'));mode.add(new Option('Original only','original'));
    mode.value=original?'original':'family';
    mode.onchange=()=>{
      original=mode.value==='original';localStorage.setItem('family-original',original?'1':'0');
      manual=next=null;setNext();
    };
    const host=node('label','Soundtrack');host.append(mode);
    body.append(host,node('p','Family shuffle starts with your first enabled MP3. Changes apply to the next race.'));
  }
  function stopPreview(){preview?.pause();preview=null;}
  async function editor(body){
    const files=node('input');files.type='file';files.multiple=true;files.accept='.mp3,audio/mpeg';files.hidden=true;
    const add=button('Add MP3s',()=>files.click(),'primary'), progress=node('progress');
    progress.max=1;progress.hidden=true;
    const note=node('p','MP3 only · 25 MB per song. The best human finisher chooses the next track.');
    note.setAttribute('role','status');
    const toolbar=node('div',null,'row'),count=node('b','Loading…'),rows=node('div',null,'library-songs');
    toolbar.append(count,add);
    body.append(toolbar,note,files,progress,rows);
    const native=node('details');
    native.append(node('summary','Original SNES tracks · 5'),node('p',originals.map(s=>s.title).join(' · ')));
    body.append(native);
    function show(items){
      ++refreshId;update(items);rows.replaceChildren();
      count.textContent='Family library · '+list.length+' enabled';
      if(!items.length)rows.append(node('p','Add a song to turn on the garage picker and race shuffle.'));
      for(const s of items){
        const row=node('section'),title=node('input');title.value=s.title;title.maxLength=100;title.setAttribute('aria-label','Song title');
        const edit=async(change)=>{
          stopPreview();
          try{
            const result=await request('/'+s.id,change?{method:'PATCH',body:JSON.stringify(change)}:{method:'DELETE'});
            show(result);note.textContent=change?'Saved.':'Song deleted.';
          }catch(e){note.textContent=e.message;}
        };
        const rename=button('Save',()=>edit({title:title.value}));rename.disabled=true;
        title.oninput=()=>rename.disabled=!title.value.trim() || title.value.trim()===s.title;
        const head=node('div',null,'row');head.append(title,rename);
        const actions=node('div',null,'bar'),toggle=node('input');toggle.type='checkbox';toggle.checked=s.enabled;
        toggle.onchange=()=>edit({enabled:toggle.checked});
        const active=node('label','Enabled');active.append(toggle);
        const play=button('Preview',async()=>{
          const same=preview?.dataset.id===s.id && !preview.paused;
          stopPreview();
          if(same)return;
          const audio=preview=new Audio(endpoint+'/'+s.id);audio.dataset.id=s.id;
          audio.onpause=()=>play.textContent='Preview';
          try{await audio.play();play.textContent='Stop';}catch{note.textContent='Preview unavailable.';}
        });
        const remove=button('Delete',()=>{if(confirm('Delete “'+s.title+'” from the Family library?'))edit(null);},'danger');
        actions.append(node('small',duration(s.duration)),play,active,remove);row.append(head,actions);rows.append(row);
      }
    }
    files.onchange=async()=>{
      const batch=[...files.files];files.value='';add.disabled=true;progress.hidden=false;
      stopPreview();
      const errors=[];
      for(const file of batch){
        note.textContent='Uploading '+file.name;progress.value=0;
        try{show(await upload(file,progress));}catch(e){errors.push(file.name+' · '+e.message);}
      }
      progress.hidden=true;add.disabled=false;
      note.textContent=errors.join(' / ')||'Saved to the Family library.';
    };
    show(await request());
  }
  return {frame,input,settings,editor,stopPreview,refresh,
    route(on,audible){
      const changed=active!==on;active=on;
      player.route(on && audible);
      if(changed)draw();
    }};
}
