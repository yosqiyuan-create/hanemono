/* Sound engine v1.1
   - sounds cut from the user's videos (sounds.js) are decoded one by one; each plays as soon as it is ready
   - until a sound is ready (or if it fails), a synthesized stand-in plays, so it is never silent
   - unlocks / resumes audio on every touch (iPhone), and keeps playing with the silent switch on
   - load errors are shown in full on the main screen (copyable)                                   */
(function (G) {
  'use strict';
  let ctx = null, master = null, enabled = true, noiseBuf = null, silentEl = null;
  const buf = {}, failed = {};
  const played = {};                    // counters per sound (for checking)
  let voices = 0, lastTick = 0, loadStarted = false;
  const MAX_VOICES = 4;                 // nail clicks at the same time

  const report = msg => { try { (G.showError || console.error)(msg); } catch (e) {} };
  const count = n => { played[n] = (played[n] || 0) + 1; };

  function b64ToArrayBuffer(b64) {
    const bin = atob(b64), len = bin.length, bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }
  function decodeOne(name, b64) {
    return new Promise(resolve => {
      const fail = err => {
        failed[name] = String(err && (err.message || err.name) || err || 'unknown');
        report('音の読み込みに失敗しました: ' + name + '\n理由: ' + failed[name] + (err && err.stack ? '\n' + err.stack : '') + '\n（この音は代わりの合成音で鳴らします）');
        resolve();
      };
      let ab;
      try { ab = b64ToArrayBuffer(b64); } catch (e) { fail(e); return; }
      let done = false;
      const okCb = d => { if (done) return; done = true; buf[name] = d; resolve(); };
      const errCb = e => { if (done) return; done = true; fail(e || new Error('decodeAudioData error')); };
      try {
        const p = ctx.decodeAudioData(ab, okCb, errCb);
        if (p && typeof p.then === 'function') p.then(okCb, errCb);
      } catch (e) { errCb(e); }
    });
  }
  async function loadAll() {
    if (loadStarted) return; loadStarted = true;
    const data = G.SND_DATA;
    if (!data) { report('音のデータ（sounds.js）が読み込めていません。\nsounds.js が index.html と同じ場所にあるか確認してください。\n（合成音で鳴らします）'); return; }
    // nail clicks first so they are ready soonest
    const names = Object.keys(data).sort((a, b) => (a.startsWith('hit') ? 0 : 1) - (b.startsWith('hit') ? 0 : 1));
    for (const n of names) await decodeOne(n, data[n]);
  }

  // Keep Web Audio audible even with the iPhone silent switch: playback session + a silent looping media element
  function mediaSession() {
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}
    try {
      if (!silentEl) {
        // 0.5 s of silence, 8 kHz mono WAV
        const n = 4000, b = new ArrayBuffer(44 + n * 2), v = new DataView(b);
        const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
        w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
        v.setUint32(24, 8000, true); v.setUint32(28, 16000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
        silentEl = document.createElement('audio');
        silentEl.src = URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
        silentEl.loop = true; silentEl.setAttribute('playsinline', ''); silentEl.volume = 0.01;
      }
      const p = silentEl.play(); if (p && p.catch) p.catch(() => {});
    } catch (e) {}
  }

  // call this from every touch: creates, unlocks and resumes the audio
  function unlock() {
    const AC = G.AudioContext || G.webkitAudioContext;
    if (!AC) { if (!unlock.warned) { unlock.warned = true; report('このブラウザは Web Audio に対応していないため音が出せません。'); } return; }
    if (!ctx) {
      try { ctx = new AC(); } catch (e) { report('音の準備（AudioContext）に失敗しました\n理由: ' + (e.message || e)); return; }
      master = ctx.createGain(); master.gain.value = 0.9; master.connect(ctx.destination);
      const len = Math.floor(ctx.sampleRate * 0.4); noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      loadAll();
    }
    if (ctx.state !== 'running') { try { const p = ctx.resume(); if (p && p.catch) p.catch(() => {}); } catch (e) {} }
    // a 1-sample buffer inside the gesture finishes the unlock on iOS
    try { const s = ctx.createBufferSource(); s.buffer = ctx.createBuffer(1, 1, ctx.sampleRate); s.connect(master); s.start(0); } catch (e) {}
    mediaSession();
  }
  ['touchstart', 'touchend', 'pointerdown', 'mousedown', 'click', 'keydown'].forEach(ev =>
    G.addEventListener(ev, unlock, { capture: true, passive: true }));
  document.addEventListener('visibilitychange', () => { if (!document.hidden && ctx && ctx.state !== 'running') { try { ctx.resume(); } catch (e) {} } });

  const can = () => enabled && ctx && ctx.state === 'running';

  /* ---- low level ---- */
  function sample(name, opt) {
    opt = opt || {};
    const b = buf[name]; if (!b) return null;
    const s = ctx.createBufferSource(); s.buffer = b;
    s.playbackRate.value = opt.rate || 1;
    const g = ctx.createGain(); g.gain.value = opt.gain == null ? 1 : opt.gain;
    let node = s;
    if (opt.lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = opt.lp; s.connect(f); node = f; }
    node.connect(g); g.connect(master);
    const t = ctx.currentTime + (opt.delay || 0);
    if (opt.dur) { s.start(t, 0, opt.dur); g.gain.setValueAtTime(g.gain.value, t + Math.max(0, opt.dur - 0.06)); g.gain.linearRampToValueAtTime(0, t + opt.dur); }
    else s.start(t);
    count(name);
    return s;
  }
  function tone(freq, t0, dur, type, vol, slide) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0); if (slide) o.frequency.exponentialRampToValueAtTime(slide, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(master); o.start(t0); o.stop(t0 + dur + 0.02);
  }
  function noise(t0, dur, freq, q, vol) {
    const s = ctx.createBufferSource(); s.buffer = noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(f); f.connect(g); g.connect(master); s.start(t0, Math.random() * 0.2); s.stop(t0 + dur + 0.02);
  }
  // stand-in metallic click (used until the real click is decoded)
  function synthClick(t0, vol, pitch) {
    const f = 6200 * pitch; tone(f, t0, 0.03, 'sine', vol); tone(f * 1.52, t0, 0.02, 'sine', vol * 0.5); noise(t0, 0.015, 6500, 3, vol * 0.8);
  }
  const hitName = () => 'hit' + Math.floor(Math.random() * 10);
  function click(t, gain, rate, lp) {
    const n = hitName();
    const s = buf[n] ? sample(n, { gain, rate, lp, delay: t - ctx.currentTime }) : null;
    if (!s) { synthClick(t, gain * 0.25, rate); count('hit(synth)'); }
    return s;
  }

  const S = {
    unlock,
    get enabled() { return enabled; },
    set enabled(v) { enabled = v; if (v) unlock(); },
    get state() { return ctx ? ctx.state : 'none'; },
    get loaded() { return Object.keys(buf).length; },
    get total() { return G.SND_DATA ? Object.keys(G.SND_DATA).length : 0; },
    get failed() { return failed; },
    get played() { return played; },

    // nail hit: metallic "kachi / chi", louder and a little higher when harder; only a few at once
    tick(impact) {
      if (!can()) return;
      const now = ctx.currentTime;
      if (voices >= MAX_VOICES || now - lastTick < 0.012) return;
      lastTick = now;
      const k = Math.min(1, impact / 450);
      const s = click(now, 0.08 + 0.55 * k * k, 0.92 + 0.22 * k + Math.random() * 0.06);
      voices++; const free = () => { voices = Math.max(0, voices - 1); };
      if (s) s.onended = free; else setTimeout(free, 40);
    },
    clack(impact) { if (!can() || voices >= MAX_VOICES) return; click(ctx.currentTime, 0.1 + 0.3 * Math.min(1, impact / 500), 0.7, 3500); },
    prop() { if (!can()) return; click(ctx.currentTime, 0.25, 0.55, 2500); },
    fire() {
      if (!can()) return; const t = ctx.currentTime;
      click(t, 0.18, 0.45, 1800); noise(t + 0.01, 0.22, 5200, 3, 0.03); count('fire');
    },
    // pocket / yakumono entry: "karan"
    karan() {
      if (!can()) return; const t = ctx.currentTime;
      const a = buf.hit3 ? sample('hit3', { gain: 0.9, rate: 0.62 }) : (synthClick(t, 0.25, 0.62), null);
      if (buf.hit5) sample('hit5', { gain: 0.6, rate: 0.78, delay: 0.05 }); else synthClick(t + 0.05, 0.18, 0.78);
      if (buf.hit1) sample('hit1', { gain: 0.35, rate: 0.7, delay: 0.11 }); else synthClick(t + 0.11, 0.12, 0.7);
      count('karan');
    },
    chucker() {
      if (!can()) return;
      if (!sample('chucker', { gain: 0.55 })) { const t = ctx.currentTime; tone(3850, t, 0.5, 'sine', 0.05); count('chucker(synth)'); }
    },
    // balls coming down into the tray
    payout(n) {
      if (!can()) return; const t = ctx.currentTime, k = Math.min(n, 13);
      for (let i = 0; i < k; i++) click(t + 0.12 + i * 0.045 + Math.random() * 0.02, 0.22 + Math.random() * 0.15, 0.75 + Math.random() * 0.15, 6000);
      count('payout');
    },
    // wings open: "buun" from video 1
    wingOpen(dur) {
      if (!can()) return; const d = Math.max(0.35, Math.min(0.8, dur || 0.6));
      if (!sample('wing', { gain: 1, dur: d })) { const t = ctx.currentTime; tone(1300, t, d, 'sawtooth', 0.05, 900); tone(140, t, d, 'square', 0.04); count('wing(synth)'); }
    },
    // V and jackpot openings: sound from video 2
    vOpen(dur) {
      if (!can()) return; const d = Math.max(0.4, Math.min(1.3, (dur || 0.7) + 0.15));
      if (!sample('vwing', { gain: 1, dur: d })) { const t = ctx.currentTime; tone(516, t, d, 'square', 0.04); tone(146, t, d, 'sawtooth', 0.05); count('vwing(synth)'); }
    },
    vEnter() { S.vOpen(1.05); },
    endChime() {
      if (!can()) return; const t = ctx.currentTime;
      [523, 659, 784].forEach((f, i) => tone(f, t + i * 0.12, 0.25, 'square', 0.05)); count('end');
    },
    test() { unlock(); setTimeout(() => S.karan(), 60); }
  };
  G.Sound = S;
})(window);
