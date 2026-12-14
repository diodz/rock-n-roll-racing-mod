// Optional test-only TURN fixture. No credentials or ports survive the worker.
// Never included in the family service or a release deployment.
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import {createRequire} from 'node:module';
import {once} from 'node:events';
import {randomInt,randomBytes} from 'node:crypto';
export async function localRelay(){
  const port=randomInt(30000,39000), username='browser-test', credential=randomBytes(24).toString('hex');
  const worker=new Worker(new URL(import.meta.url),{workerData:{port,username,credential}});
  await once(worker,'message');
  return {iceServers:[{urls:['turn:127.0.0.1:'+port+'?transport=udp'],username,credential}],
    close:()=>worker.terminate()};
}
if(!isMainThread){
  const Turn=createRequire(import.meta.url)('node-turn');
  const {port,username,credential}=workerData;
  const server=new Turn({listeningPort:port,listeningIps:['127.0.0.1'],relayIps:['127.0.0.1'],
    authMech:'long-term',realm:'localhost',credentials:{[username]:credential},debug:()=>{}});
  // Sign the ChannelBind response just like Allocate and CreatePermission.
  // Chrome retries unsigned responses and tears down the link after ~40 s.
  server.prependListener('channel_bind',(_msg,reply)=>reply.addAttribute('message-integrity'));
  server.start();
  await once(server.network.sockets[0],'listening');
  // node-turn 0.0.6 parses Send indications on the listener, but ignores
  // client ChannelData after Chrome completes ChannelBind. Only forward a
  // bound local channel to another live allocation of this disposable test.
  const listener=server.network.sockets[0];
  listener.on('message',(bytes,remote)=>{
    if(remote.address!=='127.0.0.1'||bytes.length<4||(bytes[0]&192)!==64)return;
    const length=bytes.readUInt16BE(2);
    if(length+4>bytes.length || length+7<bytes.length)return;
    const allocations=Object.values(server.allocations);
    const client=allocations.find(a=>a.transport.dst.port===remote.port);
    const dest=client?.channelBindings[bytes.readUInt16BE(0)];
    if(dest?.address!=='127.0.0.1'||!(client.permissions[dest.address]>Date.now())||
       !allocations.some(a=>a.relayedTransportAddress.port===dest.port))return;
    client.sockets[0].send(bytes.subarray(4,4+length),dest.port,dest.address);
  });
  parentPort.postMessage('ready');
}
