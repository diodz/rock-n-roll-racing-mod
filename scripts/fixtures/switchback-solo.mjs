import assert from 'node:assert/strict';

// Fresh solo career on the first planet. Each run is a number of frames
// holding acceleration, either straight (B), left (L) or right (R). No RAM
// writes, checkpoint injection, steering assistance or saved states.
export function solo(step,ram) {
  for(let i=1;i<3900 && ram[0x328]!==1;i++){
    const t=i&~1;
    step([t===1200?0x1000:[1350,1500,1650,2040,2310,3090].includes(t)?0x8000:0,0]);
  }
  assert.equal(ram[0x328],1);
  assert.equal(ram[0x13bf],37);
  assert.equal(ram[0xef1],1);
  const tape=`
    R156 B19 R32 B31 L2 B28 R56 B7 R2 B16 L2 B97 R83 B1 R5 B22 L2 B28 L2 R6 L6 B4 L2 B1
    L29 B37 L2 R4 B6 L2 B4 L2 B1 L5 B4 L2 B4 L2 B3 L15 R6 L1 B48 R2 B4 R2 B4 R2 L1 B9
    R2 B1 R8 B70 R2 B1 R5 B1 R47 B25 L2 B13 L2 B247 R2 B7 R2 B1 R5 B4 R32 B91 R2 B4
    R123 B6 L2 R4 L2 B1 L20 B16 R2 B52 L14 B2 R5 B9 L20 B4 L2 B10 L2 B55 R2 B7 R2 B7
    R2 L1 B6 R2 B4 R2 B1 R5 B4 R6 B36 R8 B4 R2 B7 R2 L4 B3 R14 B4 R2 L6 R6 B196 R14 B7 R2 B6`;
  const gates=[];
  for(const run of tape.trim().split(/\s+/)){
    const buttons={B:0x8000,L:0x8200,R:0x8100}[run[0]];
    for(let i=0;i<Number(run.slice(1));i++){
      step([buttons,0]);
      if(gates.at(-1)!==ram[0xc41])gates.push(ram[0xc41]);
    }
  }
  assert.deepEqual(gates,Array.from({length:16},(_,i)=>i));
  assert.equal(ram[0xef1],0);
  for(let i=0;i<750 && ram[0x328]===1;i++)step([0,0]);
  assert.equal(ram[0x328],3);
  console.log('PASS solo controller replay through the finish line');
}
