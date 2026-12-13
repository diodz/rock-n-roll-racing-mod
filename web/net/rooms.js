// One machine runs the game. Its second controller receives the guest's mask.
// Signaling is same-origin; the invite lives in the fragment, outside HTTP logs.
export function createRoomClient({ canvas, video, getAudioStream, onInput, onState }) {
  function invitation(link = location.href) {
    try {
      const url = new URL(link);
      if (url.origin !== location.origin) return null;
      const token = new URLSearchParams(url.hash.slice(1)).get('join');
      return /^[A-Za-z0-9_-]{32}$/.test(token ?? '') ? token : null;
    } catch {
      return null;
    }
  }
  let active;

  function report(s, status, message) {
    if (active !== s || s.status === status) return;
    s.status = status;
    onState({ role: s.role, status, invite: s.invite || '', message });
  }

  function end(s, error, message = 'Room closed.') {
    if (!s || active !== s) return;
    active = null;
    clearTimeout(s.timeout);
    clearInterval(s.watchdog);
    s.socket?.close();
    s.channel?.close();
    s.pc?.close();
    // The host's audio destination belongs to the game. Leave it running.
    s.capture?.getTracks().forEach(track => track.stop());
    if (s.role === 'guest') {
      video.pause();
      video.srcObject = null;
    } else {
      onInput(0);
    }
    onState({ role: 'none', status: error ? 'error' : 'closed', invite: '',
      message: error || message });
  }

  function playRemote() {
    const s = active;
    if (s?.role !== 'guest' || !video.srcObject) return;
    video.muted = false;
    return video.play().then(() => {
      if (s.channel?.readyState === 'open') report(s, 'connected', 'Connected as player 2.');
    }).catch(async () => {
      if (active !== s) return;
      video.muted = true;
      try {
        await video.play();
        report(s, 'muted', 'Connected. Click the picture to enable sound.');
      } catch {
        end(s, 'Your browser blocked video playback. Allow playback and try a new room.');
      }
    });
  }
  video.addEventListener('click', () => {
    if (active?.status === 'muted') playRemote();
  });

  function bindControls(s, channel) {
    if (s.channel || channel.label !== 'p2') return channel.close();
    s.channel = channel;
    channel.onopen = () => {
      if (active !== s) return;
      clearTimeout(s.timeout);
      if (s.role === 'host') {
        report(s, 'connected', 'Player 2 joined. Choose a two-player race.');
      } else if (s.status !== 'muted') {
        report(s, 'connected', 'Connected as player 2.');
      }
    };
    channel.onclose = () => end(s, null, 'The other player disconnected.');
    if (s.role !== 'host') return;
    channel.binaryType = 'arraybuffer';
    let last = 0;
    channel.onmessage = ({ data }) => {
      if (active !== s || !(data instanceof ArrayBuffer) || data.byteLength !== 2) return;
      last = performance.now();
      onInput(new DataView(data).getUint16(0) & 0xfff0);
    };
    // Release held buttons if the guest loses focus or their connection stalls.
    s.watchdog = setInterval(() => {
      if (last && performance.now() - last > 350) {
        last = 0;
        onInput(0);
      }
    }, 100);
  }

  function sendInput(mask) {
    const s = active;
    if (s?.role !== 'guest' || s.channel?.readyState !== 'open') return;
    const now = performance.now();
    mask = mask & 0xfff0;
    if ((s.lastMask === mask && now - s.lastTime < 80) || s.channel.bufferedAmount > 128) return;
    const data = new DataView(new ArrayBuffer(2));
    data.setUint16(0, mask);
    s.channel.send(data);
    s.lastMask = mask;
    s.lastTime = now;
  }

  async function signal(s, msg) {
    if (active !== s) return;
    if (msg.type === 'error') return end(s, msg.message);
    if (msg.type === 'ended') return end(s, null, 'The other player left the room.');
    if (msg.type === 'created') {
      clearTimeout(s.timeout);
      const invite = new URL(location.href);
      invite.search = '';
      invite.hash = 'join=' + msg.token;
      s.invite = invite.href;
      return report(s, 'waiting', 'Waiting for player 2. Link expires in 15 minutes.');
    }
    if (msg.type === 'paired') {
      clearTimeout(s.timeout);
      s.timeout = setTimeout(() => end(s, 'Could not connect the players. Check your network and relay settings.'), 30000);
      s.invite = '';
      report(s, 'connecting', 'Connecting players…');
      const pc = s.pc = new RTCPeerConnection({ iceServers: msg.iceServers });
      pc.onicecandidate = ({ candidate }) => {
        if (active === s && candidate) s.send({ type: 'ice', candidate });
      };
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed') end(s, 'The game connection failed. Try a new room.');
      };
      if (s.role === 'host') {
        // Capture only this game's picture and sound. No camera or microphone.
        const stream = s.capture = canvas.captureStream(60);
        for (const track of stream.getVideoTracks()) pc.addTrack(track, stream);
        for (const track of getAudioStream?.()?.getAudioTracks() ?? []) pc.addTrack(track, stream);
        bindControls(s, pc.createDataChannel('p2', { ordered: true, maxRetransmits: 1 }));
        await pc.setLocalDescription(await pc.createOffer());
        s.send({ type: 'offer', sdp: pc.localDescription.sdp });
      } else {
        pc.ondatachannel = ({ channel }) => bindControls(s, channel);
        const stream = new MediaStream();
        video.playsInline = true;
        video.autoplay = true;
        pc.ontrack = ({ track }) => {
          if (active !== s) return;
          stream.addTrack(track);
          if (track.kind === 'video') {
            video.srcObject = stream;
            playRemote();
          }
        };
      }
      return;
    }
    const pc = s.pc;
    if (msg.type === 'ice') {
      if (pc.remoteDescription) await pc.addIceCandidate(msg.candidate);
      else s.ice.push(msg.candidate);
      return;
    }
    if (msg.type === 'offer' || msg.type === 'answer') {
      await pc.setRemoteDescription(msg);
      for (const candidate of s.ice.splice(0)) await pc.addIceCandidate(candidate);
      if (msg.type === 'offer') {
        await pc.setLocalDescription(await pc.createAnswer());
        s.send({ type: 'answer', sdp: pc.localDescription.sdp });
      }
    }
  }

  function start(role, link) {
    if (active) return;
    const s = active = { role, ice: [] };
    const token = role === 'guest' && invitation(link);
    if (role === 'guest' && !token) return end(s, 'Open the original invitation link to join.');
    if (!window.RTCPeerConnection || (role === 'host' && !canvas.captureStream)) {
      return end(s, 'This browser does not support game streaming.');
    }
    report(s, 'creating', role === 'host' ? 'Opening a private room…' : 'Joining the room…');
    s.timeout = setTimeout(() => end(s, 'The room server did not respond.'), 10000);
    try {
      const url = new URL('/rooms', location.href);
      url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
      // Optional Durable Object routing uses a public prefix only. The rest
      // of the single-use invitation stays out of the HTTP upgrade request.
      const protocols = ['rnr-v1'];
      if (role === 'guest') protocols.push('join-' + token.slice(0, 12));
      const socket = s.socket = new WebSocket(url, protocols);
      s.send = msg => {
        if (active === s && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(msg));
      };
      socket.onopen = () => s.send(role === 'host' ? { type: 'create' } : { type: 'join', token });
      socket.onclose = () => end(s, 'Connection to the room server closed.');
      socket.onerror = () => end(s, 'Cannot reach the room server.');
      // Serialize SDP and ICE work even when several messages arrive together.
      let pending = Promise.resolve();
      socket.onmessage = event => {
        pending = pending.then(() => signal(s, JSON.parse(event.data)))
          .catch(() => end(s, 'Unable to connect the game stream. Try a new room.'));
      };
    } catch {
      end(s, 'Cannot reach the room server.');
    }
  }

  window.addEventListener('blur', () => sendInput(0));
  window.addEventListener('pagehide', () => end(active));
  return { get hasInvite() { return !!invitation(); },
    host: () => start('host'), join: link => start('guest', link),
    leave: () => end(active), sendInput, playRemote };
}
