import * as input from './input.js';
import {hostOnline} from './net/relay.js';

const el=id=>document.getElementById(id);
function node(tag,text,cls) {
  const n=document.createElement(tag);
  if(text) n.textContent=text;
  if(cls) n.className=cls;
  return n;
}
const keys=['Arrows · D','J / L · Z','4 / 6 · 1','Num 4 / 6 · 1'];
const loopback=['http://127.0.0.1:8080','http://localhost:8080'].includes(location.origin);

// Use the same relay for every group size. Only the host selects Online.
// No guest credentials are ever drawn on a canvas or stored in a save.
async function ensureOnline() {
  const res=await fetch('/online/start',{method:'POST',headers:{'X-RNR-Command':'start'},
    signal:AbortSignal.timeout(65000),redirect:'error'});
  if(res.status===404 || res.status===405) return; // Older launcher can already be serving on 8091.
  const result=await res.json();
  if(!res.ok || result.ready!==true) throw Error(result.error || 'Could not start online play.');
}

export function createPlayers({hooks,screens,onChange,onInput,onLost,onDone}) {
  const links=new Map();
  const panel=el('drivers'), next=el('setupDone'), back=el('setupBack');
  const connected=n=>links.get(n)?.status==='connected';
  const online=()=>[...links.keys()].filter(connected).length;
  const ready=()=>links.size===online();
  let seats=2, starting=false, signature='', previous=null, menuController;

  function configure() {
    // Reserve pending seats as well so local keyboards and pads cannot drive them.
    input.configureSeats(seats,[...links.keys()]);
    signature='';
    if(panel.open) refresh();
    onChange();
  }
  function local(seat) {
    const entry=links.get(seat);
    if(!entry) return;
    if(connected(seat) && !confirm('Disconnect Player '+seat+' and switch to local controls?')) return;
    links.delete(seat);
    entry.session?.leave();
    configure();
  }
  function leave() {
    const sessions=[...links.values()];
    links.clear();
    for(const entry of sessions) entry.session?.leave();
    configure();
  }
  async function invite(seat) {
    if(!loopback || seat<1 || seat>seats || (links.has(seat) && links.get(seat).status!=='error')) return;
    const entry={mask:0,status:'starting'};
    links.set(seat,entry);
    configure();
    function stateChanged({role,status,invite,message}) {
      if(links.get(seat)!==entry) return;
      const lost=connected(seat) && role==='none';
      entry.status=role==='none'?'error':status;
      entry.invite=invite;
      entry.message=message;
      if(lost) onLost(seat);
      configure();
    }
    try {
      await ensureOnline();
      if(links.get(seat)!==entry) return;
      entry.session=hostOnline({
        ...hooks,seat,seats,canvas:screens[seat-1],onState:stateChanged,
        onInput(mask,auto) {
          if(links.get(seat)!==entry) return;
          entry.mask=mask | (auto?input.AUTO_GAS:0);
          onInput();
        }
      });
    } catch(e) {
      stateChanged({role:'none',message:e.message || 'Could not start online play.'});
    }
  }
  function button(row,title,action,kind,seat) {
    const b=node('button',title);
    b.type='button';
    b.id=kind+seat;
    b.onclick=action;
    row.append(b);
    return b;
  }
  function seatRow(seat) {
    const row=node('div',null,'seat'), entry=links.get(seat);
    row.dataset.seat=seat;
    row.setAttribute('role','group');
    row.setAttribute('aria-label','Player '+seat);
    row.append(node('strong','P'+seat));
    const modes=node('div',null,'modes');
    const here=button(modes,'Local',()=>local(seat),'local',seat);
    const remote=button(modes,'Online',()=>invite(seat),'online',seat);
    here.setAttribute('aria-pressed',String(!entry));
    remote.setAttribute('aria-pressed',String(!!entry));
    remote.disabled=!loopback;
    row.append(modes);
    const status=node('div',null,'seatStatus');
    if(!entry) {
      status.id='keys'+seat;
      status.textContent=keys[seat-1];
    } else if(connected(seat)) {
      status.append(node('span','Connected','connected'));
    } else if(entry.invite) {
      const copy=button(status,entry.copied?'Copied':'Copy link',async()=>{
        try {
          await navigator.clipboard.writeText(entry.invite);
          entry.copied=true;
          copy.textContent='Copied';
        } catch {
          if(links.get(seat)!==entry || !entry.invite) return;
          const field=node('input');
          field.setAttribute('aria-label','Player '+seat+' invitation');
          field.readOnly=true;
          field.value=entry.invite;
          status.replaceChildren(field);
          field.focus();
          field.select();
          el('seatNote').textContent='Copy the selected link and send it privately to Player '+seat+'.';
        }
      },'copy',seat);
      copy.title=entry.message;
    } else if(entry.status==='error') {
      button(status,'Retry',()=>invite(seat),'retry',seat);
    } else {
      status.textContent=entry.status==='starting'?'Starting…':'Connecting…';
    }
    row.append(status);
    return row;
  }
  function refresh() {
    const focus=document.activeElement.id;
    const pending=links.size-online();
    const error=[...links].find(([,entry])=>entry.status==='error');
    el('readyCount').textContent=(seats-pending)+' / '+seats+' ready';
    el('seatList').replaceChildren(...Array.from({length:seats},(_,i)=>seatRow(i+1)));
    el('setupHint').textContent=loopback?
      'Share this screen locally or invite online players for up to 2 hours.':
      'Local players share this screen. Open the game on port 8080 with Play in browser.cmd for online play.';
    el('seatNote').textContent=error?'P'+error[0]+' · '+error[1].message+' Choose Retry or Local.':
      pending?'Send each player their own link. Links work once and expire in 15 minutes.':
      links.size?(starting?'Player 1 chooses the difficulty. ':'')+'Keep this tab visible while playing.':'';
    el('seatNote').classList.toggle('error',!!error);
    next.disabled=!!pending;
    next.textContent=starting?'Continue':'Done';
    back.hidden=!starting;
    signature='';
    updateAssignments();
    if(panel.open && !panel.contains(document.activeElement)) {
      const target=el(focus) || (pending?panel.querySelector('.seat button[aria-pressed="true"]'):next);
      target?.focus({preventScroll:true});
    }
  }
  function updateAssignments() {
    const devices=input.gamepads();
    const sig=JSON.stringify(devices);
    if(sig===signature) return;
    signature=sig;
    if(!devices.some(p=>p.index===menuController)) {
      menuController=(devices.find(p=>p.seat===1) || devices[0])?.index;
      previous=null;
    }
    const holder=el('assignments');
    holder.replaceChildren();
    for(let n=1;n<=seats;n++) {
      const label=el('keys'+n), pad=devices.find(d=>d.seat===n);
      if(label) label.textContent=pad?'Pad '+(pad.index+1):keys[n-1];
    }
    if(!devices.length) holder.append(node('p','Press a button on each controller to connect it.'));
    for(const {name,index,seat} of devices) {
      const label=node('label','Pad '+(index+1)+' · '+name.split(' (')[0]);
      const select=node('select');
      for(let n=0;n<=seats;n++) {
        if(!links.has(n)) select.add(new Option(n?'P'+n:'Off',String(n)));
      }
      select.value=String(seat);
      select.onchange=()=>{input.assignPad(index,+select.value);updateAssignments();};
      label.append(select);
      holder.append(label);
    }
  }

  function close(proceed) {
    if(!panel.open) return;
    if(!proceed && starting && links.size) {
      if(!confirm('Go back to the player count? This cancels invitations and disconnects online players.')) return;
      leave();
    } else if(!ready()) {
      el('seatNote').textContent='Wait for each online player to connect or switch their seat to Local.';
      return;
    }
    onDone(starting,proceed);
    panel.close();
  }
  panel.oncancel=e=>{e.preventDefault();close(false);};
  back.onclick=()=>close(false);
  next.onclick=()=>close(true);

  // Navigate the same rows with player one's controller or the arrow keys.
  // Highlighting Online is inert until the player confirms it.
  function navigate(bits) {
    if(bits&128) return close(false);
    if(bits&4096) return next.click();
    const active=document.activeElement;
    if(bits&32768) {
      if(panel.contains(active)) active?.click();
      return;
    }
    const rows=[...panel.querySelectorAll('.seat,.setupFooter')]
      .map(row=>[...row.querySelectorAll('button:not(:disabled):not([hidden])')])
      .filter(row=>row.length);
    const y=rows.findIndex(row=>row.includes(active));
    if(y===-1) return rows[0][0].focus();
    const x=rows[y].indexOf(active);
    const dy=bits&2048?-1:bits&1024?1:0;
    const dx=bits&512?-1:bits&256?1:0;
    const row=rows[(y+dy+rows.length)%rows.length];
    const target=dy && row.includes(next)?next:row[Math.min(row.length-1,Math.max(0,x+dx))];
    target.focus();
  }
  panel.onkeydown=e=>{
    if(e.ctrlKey || e.metaKey || e.altKey || e.target.matches('input,select')) return;
    const bits={ArrowUp:2048,ArrowDown:1024,ArrowLeft:512,ArrowRight:256,KeyD:32768,
      KeyF:128,KeyG:4096}[e.code];
    if(!bits) return;
    e.preventDefault();
    if(!e.repeat) navigate(bits);
  };
  function updatePads() {
    updateAssignments();
    const bits=menuController===undefined?0:input.menuPad(menuController);
    if(previous===null && bits) return;
    const tapped=bits & ~previous;
    previous=bits;
    if(tapped&0x9f80) navigate(tapped);
  }
  return {
    setCount(count) {
      if(![2,3,4].includes(count)) return false;
      if(seats===count) return true;
      if(links.size) return false;
      seats=count;
      configure();
      return true;
    },
    get count(){return seats;},
    get open(){return links.size>0;},
    get online(){return online();},
    get ready(){return ready();},
    remote:n=>links.has(n),
    read:n=>links.has(n)?links.get(n).mask:input.player(n-1),
    show(newGame) {
      starting=newGame;
      menuController=undefined;
      previous=null;
      el('pads').open=false;
      refresh();
      panel.showModal();
      (next.disabled?panel.querySelector('.seat button[aria-pressed="true"]'):next).focus();
    },
    updatePads,leave
  };
}
