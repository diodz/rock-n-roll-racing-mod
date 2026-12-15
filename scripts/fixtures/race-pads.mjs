// Test drivers aim one update ahead at the next cell. Read only live car
// positions and the next route cells, then return ordinary pad inputs.
export function racePads(ram){
  const r=Buffer.from(ram.buffer,ram.byteOffset,ram.byteLength);
  const gas=0x8000,left=0x200,right=0x100,L=0x20,R=0x10;
  if(r[0x328]!==1)return [0,0,0,0];
  return [0,1,2,3].map(i=>{
    const x=r.readIntLE(0xdc+3*i,3)/256+r.readInt8(0x80+i)/4;
    const y=r.readIntLE(0xee+3*i,3)/256+r.readInt8(0x84+i)/8;
    const cell=r[0xa99+r[0xc31+i]];
    const du=(cell%8)*192+96-(x+2*y+94);
    const dv=(cell>>3)*192+96-(2*y-x+1137);
    const target=Math.atan2(-du-dv,du-dv)*16/Math.PI;
    const turn=(target-r[0xc7a+i]+48)%32-16;
    return gas|(turn>1.1?left:turn< -1.1?right:0)|
      (Math.abs(turn)>=4?(turn>0?L:R):0);
  });
}
