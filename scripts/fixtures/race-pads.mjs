// Test drivers aim one update ahead at the next cell. Read only live car
// positions and the next route cells, then return ordinary pad inputs.
export function racePads(ram,nextTarget){
  const r=Buffer.from(ram.buffer,ram.byteOffset,ram.byteLength);
  const gas=0x8000,left=0x200,right=0x100,L=0x20,R=0x10;
  if(r[0x328]!==1)return [0,0,0,0];
  return [0,1,2,3].map(i=>{
    const x=r.readIntLE(0xdc+3*i,3)/256+r.readInt8(0x80+i)/4;
    const y=r.readIntLE(0xee+3*i,3)/256+r.readInt8(0x84+i)/8;
    const [cell,lane,rLane=96]=nextTarget?nextTarget(i):[r[0xa99+r[0xc31+i]],96];
    const du=(cell%8)*192+lane-(x+2*y+94);
    const dv=(cell>>3)*192+rLane-(2*y-x+1137);
    const target=Math.atan2(-du-dv,du-dv)*16/Math.PI;
    const turn=(target-r[0xc7a+i]+48)%32-16;
    return gas|(turn>1.1?left:turn< -1.1?right:0)|
      (Math.abs(turn)>=4?(turn>0?L:R):0);
  });
}

// Crossing cells have two exits. Walk the course once, continuing straight
// through junctions, then use the last credited marker to resolve repeat visits.
export function raceRoute(r){
  const route=[],markers=[];
  let cell=r[0x1f42];
  do {
    if(r[0xdb5+markers.length]===cell)markers.push(route.length);
    route.push(cell);
    const tile=r[0x1b00+16*cell];
    cell=[12,14,20,23].includes(tile)?2*cell-route.at(-2):r[0xa99+cell];
    if(route.length>128 || !(cell>=0 && cell<64))throw Error('Invalid course path');
  } while(cell!==route[0]);
  if(!markers.length || r[0xdb5+markers.length]!==255)throw Error('Incomplete course path');
  return i=>{
    const current=r[0xc31+i],gate=r[0xc41+i]%markers.length;
    const from=r[0xc39+i]===15 ? markers.at(-1) : gate?markers[gate-1]:0;
    let at=route.indexOf(current,from);
    if(at<0)at=route.indexOf(current);
    const next=at<0?r[0xa99+current]:route[(at+1)%route.length];
    // Stay inside through the last cell and corner on the long downhill
    // straight of course 36. A center-line approach hits the bumper head-on.
    for(const k of [current,next]){
      const t=0x1b00+16*k,shape=r[t],strip=r[t+14],effect=r[t+15];
      if((shape===4 || shape===5) && strip && (effect===3 || effect===4)){
        const dir=effect===3?1:-1;
        if(dir*(next-current)<0)return shape===4?[next,96,strip===1?55:132]:[next,strip===2?130:strip===1?134:60,96];
      }
    }
    return [next,r[0x13bf]===36 && (next===8 || next===0)?50:96];
  };
}
