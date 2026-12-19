/* Sound engine: uses the sounds cut from the user's videos (sounds.js) + a few light synthesized helpers */
(function (G) {
  'use strict';
  let ctx = null, master = null, enabled = true, ready = false;
  const buf = {};
  let voices = 0;                      // nail-hit voices playing right now
  const MAX_VOICES = 4;                // keep simultaneous nail clicks to a few
  let lastTick = 0, vLoop = null;

  function b64ToArrayBuffer(b64) {
    const bin = atob(b64), len = bin.length, bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }
  function decode(name, b64) {
    return new Promise(res => {
      try {
        const p = ctx.decodeAudioData(b64ToArrayBuffer(b64), d => { buf[name] = d; res(); }, () => res());
        if (p && p.catch) p.catch(() => res());
      } catch (e) { res(); }
    });
  }
  function init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0.9; master.connect(ctx.destination);
    // iOS unlock
    const s = ctx.createBufferSource(); s.buffer = ctx.createBuffer(1, 1, 22050); s.connect(master); s.start(0);
    const data = G.SND_DATA || {};
    Promise.all(Object.keys(data).map(k => decode(k, data[k]))).then(() => { ready = true; });
  }
  const ok = () => enabled && ctx && ctx.state === 'running' && ready;

  function play(name, opt) {
    opt = opt || {};
    const b = buf[name]; if (!b) return null;
    const s = ctx.createBufferSource(); s.buffer = b;
    s.playbackRate.value = opt.rate || 1;
    const g = ctx.createGain(); g.gain.value = opt.gain == null ? 1 : opt.gain;
    let node = s;
    if (opt.lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = opt.lp; s.connect(f); node = f; }
    node.connect(g); g.connect(master);
    const t = ctx.currentTime + (opt.delay || 0);
    if (opt.dur) { s.start(t, opt.offset || 0, opt.dur); g.gain.setValueAtTime(g.gain.value, t + opt.dur - 0.06); g.gain.linearRampToValueAtTime(0, t + opt.dur); }
    else s.start(t, opt.offset || 0);
    if (opt.loop) s.loop = true;
    return { s, g };
  }
  const hitName = () => 'hit' + Math.floor(Math.random() * 10);

  const S = {
    init,
    get ready() { return ready; },
    get decoded() { return Object.keys(buf).length; },
    get enabled() { return enabled; },
    set enabled(v) { enabled = v; if (!v) S.stopV(); },

    // ball hits a nail: metallic "kachi / chi". Louder and slightly higher when it hits harder.
    tick(impact) {
      if (!ok()) return;
      const now = ctx.currentTime;
      if (voices >= MAX_VOICES || now - lastTick < 0.012) return;
      lastTick = now;
      const k = Math.min(1, impact / 450);
      const v = play(hitName(), { gain: 0.08 + 0.55 * k * k, rate: 0.92 + 0.22 * k + Math.random() * 0.06 });
      if (v) { voices++; v.s.onended = () => { voices--; }; }
    },
    clack(impact) { if (!ok() || voices >= MAX_VOICES) return; const k = Math.min(1, impact / 500); const v = play(hitName(), { gain: 0.1 + 0.3 * k, rate: 0.7, lp: 3500 }); if (v) { voices++; v.s.onended = () => { voices--; }; } },
    prop(impact) { if (!ok()) return; play(hitName(), { gain: 0.25, rate: 0.55, lp: 2500 }); },

    // launcher: the hammer strikes the ball, ball runs up the rail
    fire() {
      if (!ok()) return;
      play(hitName(), { gain: 0.18, rate: 0.45, lp: 1800 });
      const n = ctx.createBufferSource(), len = ctx.sampleRate * 0.25, nb = ctx.createBuffer(1, len, ctx.sampleRate), d = nb.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
      n.buffer = nb; const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 5200; f.Q.value = 3;
      const g = ctx.createGain(); g.gain.value = 0.03; n.connect(f); f.connect(g); g.connect(master); n.start();
    },
    // pocket entry: "karan"
    karan() {
      if (!ok()) return;
      play('hit3', { gain: 0.9, rate: 0.62 });
      play('hit5', { gain: 0.6, rate: 0.78, delay: 0.05 });
      play('hit1', { gain: 0.35, rate: 0.7, delay: 0.11 });
    },
    // chucker beep from the video
    chucker() { if (!ok()) return; play('chucker', { gain: 0.55 }); },
    // balls coming down into the tray: a short run of real clicks
    payout(n) {
      if (!ok()) return;
      const k = Math.min(n, 13);
      for (let i = 0; i < k; i++) play(hitName(), { gain: 0.22 + Math.random() * 0.15, rate: 0.75 + Math.random() * 0.15, lp: 6000, delay: 0.12 + i * 0.045 + Math.random() * 0.02 });
    },
    // wings open (normal): "buun" cut from video 1
    wingOpen(dur) { if (!ok()) return; play('wing', { gain: 1, dur: Math.max(0.35, Math.min(0.8, dur || 0.8)) }); },
    // V / jackpot: sound from video 2, timed with each wing opening
    vOpen(dur) { if (!ok()) return; play('vwing', { gain: 1, dur: Math.max(0.4, Math.min(1.3, (dur || 1) + 0.15)) }); },
    vEnter() { if (!ok()) return; play('vwing', { gain: 1, dur: 1.2 }); },
    stopV() { if (vLoop) { try { vLoop.s.stop(); } catch (e) {} vLoop = null; } },
    // end of jackpot
    endChime() {
      if (!ok()) return; const t = ctx.currentTime;
      [523, 659, 784].forEach((fq, i) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'square'; o.frequency.value = fq; g.gain.setValueAtTime(0.0001, t + i * 0.12); g.gain.exponentialRampToValueAtTime(0.05, t + i * 0.12 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.12 + 0.25); o.connect(g); g.connect(master); o.start(t + i * 0.12); o.stop(t + i * 0.12 + 0.3); });
    }
  };
  G.Sound = S;
})(window);
