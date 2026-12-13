// WebSocket guest stream. Only the game canvas and its Web Audio destination
// enter this path. No microphone, camera or desktop capture.
const JPEG = 1, AUDIO = 2, ACK = 3;
const MAX_FRAME = 60 * 1024;
const RATE = 24000, SAMPLES = 768;
// Dimensions uniquely identify each display aspect, so JPEG packets keep
// their original two-byte header. Both sides apply the same allowlist.
const CLASSIC = [[256,224], [384,336], [512,448]];
const WIDE = [[256,168], [480,270], [640,360]];

function aspectOf(width, height) {
  const matches = ([w,h]) => width === w && height === h;
  if (CLASSIC.some(matches)) return 'classic';
  if (WIDE.some(matches)) return 'wide';
}

// Check JPEG frame dimensions before asking the browser to allocate a bitmap.
// Canvas encoders can include variable-length metadata before the SOF marker.
function jpegAspect(packet) {
  if (packet.length > MAX_FRAME || packet[2] !== 0xff || packet[3] !== 0xd8) return;
  for (let i = 4; i + 3 < packet.length;) {
    if (packet[i++] !== 0xff) return;
    while (packet[i] === 0xff) i++;
    const marker = packet[i++];
    const length = (packet[i] << 8) | packet[i+1];
    if (length < 2 || i + length > packet.length) return;
    if (marker >= 0xc0 && marker <= 0xc2 && length >= 8) {
      return aspectOf((packet[i+5] << 8) | packet[i+6], (packet[i+3] << 8) | packet[i+4]);
    }
    if (marker === 0xda || marker === 0xd9) return;
    i += length;
  }
}

// Load this module directly as a worklet to avoid a separate script or blob URL.
if (typeof AudioWorkletProcessor !== 'undefined') {
  class RelayAudio extends AudioWorkletProcessor {
    constructor() {
      super();
      this.phase = this.sum = this.n = this.position = 0;
      this.packet = new Uint8Array(1 + 2 * SAMPLES);
      this.packet[0] = AUDIO;
    }
    process(inputs) {
      const [left, right = left] = inputs[0];
      if (!left) return true;
      for (let i = 0; i < left.length; ++i) {
        this.sum += (left[i] + right[i]) * 0.5;
        this.n++;
        this.phase += RATE;
        if (this.phase < sampleRate) continue;
        this.phase -= sampleRate;
        const sample = Math.round(Math.max(-1, Math.min(1, this.sum / this.n)) * 32767);
        this.n = this.sum = 0;
        this.packet[1 + this.position * 2] = sample;
        this.packet[2 + this.position * 2] = sample >> 8;
        if (++this.position === SAMPLES) {
          this.port.postMessage(this.packet);
          this.position = 0;
        }
      }
      return true;
    }
  }
  registerProcessor('rnr-relay', RelayAudio);
}

export function createStreamHost({ canvas, getAudioStream, sendPacket, onError }) {
  let closed = false, timer, audio, tap, source;
  let interval = 36, sequence = 0, lastAck = performance.now();
  let adaptive = false, tier = 1, healthy = 0;
  const pending = new Map();
  const capture = document.createElement('canvas');
  const ctx = capture.getContext('2d', { alpha: false });

  function enhanced() {
    return adaptive && (canvas.dataset.hd === '1' || canvas.dataset.aspect === 'wide');
  }
  function reduce() {
    healthy = 0;
    tier = Math.max(0, tier - 1);
  }
  function draw() {
    // The optional scene renderer supplies just this driver's image. Render
    // it once per capture, outside retries. Keep the unfiltered 2D fallback
    // available if the GPU context disappears.
    let source;
    try { source = canvas.rnrStreamSource?.() || canvas; }
    catch { source = canvas; }
    if (!source.width || !source.height) source = canvas;
    const wide = canvas.dataset.aspect === 'wide';
    const [width,height] = (adaptive && wide ? WIDE : CLASSIC)[enhanced() ? tier : 0];
    if (capture.width !== width) capture.width = width;
    if (capture.height !== height) capture.height = height;
    // A legacy guest always expects a 4:3 picture. Letterbox the full
    // widescreen viewport, preserving left and right visibility for that seat.
    const pictureHeight = wide && !adaptive ? WIDE[0][1] : height;
    if (height !== pictureHeight) {
      ctx.fillStyle = 'black';
      ctx.fillRect(0, 0, width, height);
    }
    ctx.imageSmoothingEnabled = source.width > width || source.height > pictureHeight;
    ctx.drawImage(source, 0, (height-pictureHeight)/2, width, pictureHeight);
  }
  function jpeg(quality) {
    return new Promise(resolve => capture.toBlob(resolve, 'image/jpeg', quality));
  }

  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    tap?.disconnect();
    tap?.port.close();
    source?.disconnect();
    audio?.close().catch(() => {});
    // The local game owns its audio destination and keeps playing after hang up.
  }
  function fail(error) {
    if (closed) return;
    close();
    onError?.(error.message || String(error));
  }
  async function startAudio() {
    const stream = getAudioStream?.();
    if (!stream?.getAudioTracks().length) return;
    audio = new AudioContext({ latencyHint: 'interactive' });
    await audio.resume();
    if (closed) return;
    await audio.audioWorklet.addModule(import.meta.url);
    if (closed) return;
    source = audio.createMediaStreamSource(stream);
    tap = new AudioWorkletNode(audio, 'rnr-relay', { numberOfOutputs: 0 });
    tap.port.onmessage = ({ data }) => {
      if (closed) return;
      try { sendPacket(data); } catch (e) { fail(e); }
    };
    source.connect(tap);
  }
  async function encode() {
    if (closed) return;
    const start = performance.now();
    // Keep at most four unacknowledged frames in transit. Recover even if an
    // acknowledgement was dropped under congestion.
    if (pending.size >= 4 && start - lastAck < 750) {
      timer = setTimeout(encode, 12);
      return;
    }
    if (pending.size >= 4) {
      pending.clear();
      reduce();
    }
    try {
      draw();
      let blob = await jpeg(interval > 60 ? 0.59 : 0.76);
      if (closed) return;
      if (blob && blob.size + 2 > MAX_FRAME) {
        // Retry the same capture at lower quality and shrink future frames.
        // Never fragment, truncate or discard an already encrypted packet.
        reduce();
        blob = await jpeg(0.44);
        if (closed) return;
        if (blob && blob.size + 2 > MAX_FRAME) {
          timer = setTimeout(encode, Math.max(0, interval - (performance.now() - start)));
          return;
        }
      }
      if (!blob) throw Error('Unable to encode the game screen.');
      const packet = new Uint8Array(2 + blob.size);
      packet[0] = JPEG;
      packet[1] = sequence++ & 255;
      packet.set(new Uint8Array(await blob.arrayBuffer()), 2);
      if (closed) return;
      const now = performance.now();
      pending.set(packet[1], now);
      if (sendPacket(packet) === false) {
        pending.delete(packet[1]);
        reduce();
        interval = Math.min(120, interval + 15);
      } else if (pending.size >= 4) {
        reduce();
        interval = Math.min(120, interval + 6);
      } else {
        if (enhanced() && now - start > 34) reduce();
        interval = Math.max(34, interval - 1);
      }
      timer = setTimeout(encode, Math.max(0, interval - (performance.now() - start)));
    } catch (e) { fail(e); }
  }
  startAudio().catch(fail);
  encode();
  return {
    enableAdaptive() { adaptive = true; },
    receive(bytes) {
      if (closed || bytes[0] !== ACK || bytes.length !== 2) return;
      const sent = pending.get(bytes[1]);
      if (sent === undefined) return;
      pending.delete(bytes[1]);
      lastAck = performance.now();
      // Adapt each seat independently. Congestion lowers quality promptly,
      // recovery requires a sustained period of timely acknowledgements.
      if (!enhanced()) {
        tier = 1;
        healthy = 0;
      } else if (lastAck - sent > 150) {
        reduce();
      } else if (lastAck - sent > 90 || interval > 40) {
        healthy = 0;
      } else if (++healthy >= 45) {
        tier = Math.min(2, tier + 1);
        healthy = 0;
      }
    },
    close,
  };
}

export function createStreamGuest({ canvas, sendPacket, onError }) {
  const ctx = canvas.getContext('2d', { alpha: false });
  let closed = false, muted = false, decoding = false, latest;
  let audio, volume, next = 0;
  function stopAudio() {
    audio?.close().catch(() => {});
    audio = volume = undefined;
  }
  function close() {
    if (closed) return;
    closed = true;
    latest = null;
    stopAudio();
  }
  function fail(error) {
    if (closed) return;
    close();
    onError?.(error.message || String(error));
  }
  async function resume() {
    // Audio is optional. Some mobile browsers suspend it on a call or
    // tab switch, and some WebKit builds have no Web Audio at all.
    if (closed || typeof AudioContext !== 'function' || audio?.state === 'running') return;
    try {
      if (!audio || audio.state === 'closed') {
        audio = new AudioContext({ latencyHint: 'interactive' });
        volume = audio.createGain();
        volume.gain.value = muted ? 0 : 1;
        volume.connect(audio.destination);
      }
      next = 0;
      if (audio.state !== 'running') await audio.resume();
    } catch {
      // Keep the video and controls live. The next tap can retry audio.
      if (!volume) stopAudio();
    }
  }
  function setMuted(value) {
    muted = !!value;
    if (volume) volume.gain.value = muted ? 0 : 1;
  }
  function play(packet) {
    if (audio?.state !== 'running' || packet.length !== 1 + 2 * SAMPLES) return;
    const now = audio.currentTime;
    if (next - now > 0.18) return;
    if (next < now + 0.005) next = now + 0.064;
    const buffer = audio.createBuffer(1, SAMPLES, RATE);
    const samples = buffer.getChannelData(0);
    const data = new DataView(packet.buffer, packet.byteOffset + 1, SAMPLES * 2);
    for (let i = 0; i < SAMPLES; ++i) samples[i] = data.getInt16(i * 2, true) / 32768;
    const node = audio.createBufferSource();
    node.buffer = buffer;
    node.connect(volume);
    node.start(next);
    next += SAMPLES / RATE;
  }
  async function decode() {
    decoding = true;
    try {
      while (latest && !closed) {
        const bytes = latest;
        latest = null;
        const frame = await createImageBitmap(new Blob([bytes.subarray(2)], { type: 'image/jpeg' }));
        try {
          const aspect = aspectOf(frame.width, frame.height);
          if (!closed && aspect) {
            if (canvas.width !== frame.width) canvas.width = frame.width;
            if (canvas.height !== frame.height) canvas.height = frame.height;
            if (canvas.dataset.aspect !== aspect) canvas.dataset.aspect = aspect;
            ctx.drawImage(frame, 0, 0);
            canvas.dispatchEvent(new CustomEvent('rnr-frame'));
            sendPacket(Uint8Array.of(ACK, bytes[1]));
          }
        } finally {
          frame.close();
        }
      }
    } catch (e) { fail(e); }
    finally { decoding = false; }
  }
  function receive(bytes) {
    if (closed) return;
    if (bytes[0] === AUDIO) {
      try { play(bytes); } catch { stopAudio(); }
      return;
    }
    try {
      if (bytes[0] === JPEG && jpegAspect(bytes)) {
        // Keep a single latest picture while decoding. Retire a superseded
        // frame immediately, and acknowledge displayed frames after drawing.
        if (latest) sendPacket(Uint8Array.of(ACK, latest[1]));
        latest = bytes;
        if (!decoding) decode();
      }
    } catch (e) { fail(e); }
  }
  return { receive, close, setMuted, resume };
}
