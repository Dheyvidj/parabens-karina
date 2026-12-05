// Sons gerados na hora (WebAudio) + música de parabéns em arquivo.

const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.songBuffer = null;
    this.songSource = null;
    this.musicTimer = null;
    this.mic = null;
  }

  init() {
    if (this.ctx) return;
    // iPhone: toca mesmo com a chave de silencioso ligada
    try {
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
    } catch (e) {}
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());

    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    this.master.connect(ctx.destination);

    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this._impulse(2.6, 2.2);
    const wet = ctx.createGain();
    wet.gain.value = 0.32;
    this.reverb.connect(wet).connect(this.master);

    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = 0.32;
    this.musicBus.connect(this.master);
    this.musicBus.connect(this.reverb);

    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = 0.8;
    this.sfxBus.connect(this.master);
    const send = ctx.createGain();
    send.gain.value = 0.45;
    this.sfxBus.connect(send).connect(this.reverb);

    this.songBus = ctx.createGain();
    this.songBus.gain.value = 1;
    this.songBus.connect(this.master);

    this._noise = this._noiseBuffer(2);

    // iOS: toca um buffer vazio dentro do toque pra destravar o áudio
    const b = ctx.createBufferSource();
    b.buffer = ctx.createBuffer(1, 1, 22050);
    b.connect(ctx.destination);
    b.start(0);
    if (ctx.state === 'suspended') ctx.resume();
  }

  _impulse(seconds, decay) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  _noiseBuffer(seconds) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  setMuted(m) {
    this.muted = m;
    if (!this.ctx) return;
    this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.05);
  }

  // Sino de caixinha de música
  bell(freq, when, { vol = 0.25, decay = 1.4, bus } = {}) {
    const ctx = this.ctx;
    if (!ctx) return;
    const out = ctx.createGain();
    out.connect(bus || this.sfxBus);
    out.gain.setValueAtTime(0.0001, when);
    out.gain.exponentialRampToValueAtTime(vol, when + 0.006);
    out.gain.exponentialRampToValueAtTime(0.0001, when + decay);
    const partials = [
      [1, 1, 'sine'],
      [2.0, 0.35, 'sine'],
      [3.01, 0.12, 'triangle'],
      [4.2, 0.05, 'sine'],
    ];
    for (const [ratio, g, type] of partials) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = freq * ratio;
      const gg = ctx.createGain();
      gg.gain.value = g;
      o.connect(gg).connect(out);
      o.start(when);
      o.stop(when + decay + 0.05);
    }
  }

  // Som ao pegar vela: sobe de tom a cada vela
  chime(i) {
    if (!this.ctx) return;
    const scale = [72, 74, 76, 79, 81, 84, 86, 88, 91, 93, 96];
    const m = scale[i % scale.length];
    const t = this.ctx.currentTime + 0.01;
    this.bell(mtof(m), t, { vol: 0.22, decay: 1.2 });
    this.bell(mtof(m + 7), t + 0.09, { vol: 0.16, decay: 1.4 });
  }

  sparkle() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const notes = [84, 88, 91, 96, 100];
    notes.forEach((n, k) => this.bell(mtof(n), t + k * 0.06, { vol: 0.08, decay: 0.9 }));
  }

  whoosh(dur = 0.5, vol = 0.35, from = 600, to = 2200) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this._noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 0.8;
    bp.frequency.setValueAtTime(from, t);
    bp.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(bp).connect(g).connect(this.sfxBus);
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
  }

  boom(vol = 0.5) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    // estalo
    const src = ctx.createBufferSource();
    src.buffer = this._noise;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(3200, t);
    lp.frequency.exponentialRampToValueAtTime(300, t + 0.6);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    src.connect(lp).connect(g).connect(this.sfxBus);
    src.start(t, Math.random());
    src.stop(t + 1);
    // grave
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(40, t + 0.4);
    const og = ctx.createGain();
    og.gain.setValueAtTime(vol * 0.8, t);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    o.connect(og).connect(this.sfxBus);
    o.start(t);
    o.stop(t + 0.55);
    // brilhinhos
    for (let k = 0; k < 6; k++) {
      this.bell(mtof(90 + Math.floor(Math.random() * 12)), t + 0.25 + Math.random() * 0.5, { vol: 0.03, decay: 0.4 });
    }
  }

  // Caixinha de música de fundo: C - Am - F - G
  startMusic() {
    if (!this.ctx || this.musicTimer) return;
    const chords = [
      [48, [72, 76, 79, 84, 88]],
      [45, [69, 72, 76, 81, 84]],
      [41, [65, 69, 72, 77, 81]],
      [43, [67, 71, 74, 79, 83]],
    ];
    const pattern = [0, 2, 1, 3, 2, 4, 3, 1];
    const eighth = 60 / 74 / 2;
    let step = 0;
    let next = this.ctx.currentTime + 0.15;
    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = 1;
    this.musicGain.connect(this.musicBus);
    const bus = this.musicGain;
    const tick = () => {
      while (next < this.ctx.currentTime + 0.4) {
        const bar = Math.floor(step / 8) % chords.length;
        const [bass, tones] = chords[bar];
        const i = step % 8;
        this.bell(mtof(tones[pattern[i]]), next, { vol: i === 0 ? 0.2 : 0.13, decay: 1.6, bus });
        if (i === 0) this.bell(mtof(bass), next, { vol: 0.22, decay: 2.6, bus });
        if (i === 4) this.bell(mtof(bass + 7), next, { vol: 0.1, decay: 1.8, bus });
        next += eighth;
        step++;
      }
    };
    tick();
    this.musicTimer = setInterval(tick, 100);
  }

  stopMusic(fade = 1.2) {
    if (!this.musicTimer) return;
    clearInterval(this.musicTimer);
    this.musicTimer = null;
    const g = this.musicGain;
    g.gain.setTargetAtTime(0.0001, this.ctx.currentTime, fade / 4);
    setTimeout(() => g.disconnect(), fade * 1000 + 3000);
  }

  async decodeSong(arr) {
    if (!this.ctx || !arr) return;
    try {
      this.songBuffer = await new Promise((ok, fail) => this.ctx.decodeAudioData(arr, ok, fail));
    } catch (e) {
      console.warn('Música não carregou', e);
    }
  }

  playSong() {
    if (!this.ctx || !this.songBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.songBuffer;
    this.songBus.gain.cancelScheduledValues(this.ctx.currentTime);
    this.songBus.gain.setValueAtTime(1, this.ctx.currentTime);
    src.connect(this.songBus);
    src.start();
    this.songSource = src;
  }

  fadeSong(seconds = 2.5) {
    if (!this.songSource) return;
    const t = this.ctx.currentTime;
    this.songBus.gain.setTargetAtTime(0.0001, t, seconds / 4);
    const s = this.songSource;
    setTimeout(() => {
      try { s.stop(); } catch (e) {}
    }, seconds * 1000 + 200);
    this.songSource = null;
  }

  // ---------- Microfone (assoprar velas) ----------
  async startMic() {
    if (!this.ctx) throw new Error('sem áudio');
    this.micWanted = true;
    try {
      if (navigator.audioSession) navigator.audioSession.type = 'play-and-record';
    } catch (e) {}
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false },
    });
    if (!this.micWanted) {
      // chegou tarde (já desistimos do microfone)
      stream.getTracks().forEach((t) => t.stop());
      throw new Error('cancelado');
    }
    // abaixa a música pra ela não assoprar as velas sozinha
    this.songBus.gain.setTargetAtTime(0.15, this.ctx.currentTime, 0.1);
    const src = this.ctx.createMediaStreamSource(stream);
    const an = this.ctx.createAnalyser();
    an.fftSize = 1024;
    src.connect(an);
    this.mic = { stream, an, buf: new Float32Array(an.fftSize), floor: 0.02, t0: performance.now() };
  }

  // Volume atual do microfone (0..1) e se está assoprando
  micLevel() {
    const m = this.mic;
    if (!m) return { rms: 0, blowing: false };
    m.an.getFloatTimeDomainData(m.buf);
    let s = 0;
    for (let i = 0; i < m.buf.length; i++) s += m.buf[i] * m.buf[i];
    const rms = Math.sqrt(s / m.buf.length);
    // primeiros 600ms: mede o barulho ambiente
    if (performance.now() - m.t0 < 600) {
      m.floor = Math.max(m.floor, rms);
      return { rms, blowing: false };
    }
    const threshold = Math.max(0.09, m.floor * 3);
    // precisa de ~150ms de sopro contínuo
    const now = performance.now();
    if (rms > threshold) {
      if (!m.overSince) m.overSince = now;
    } else m.overSince = 0;
    return { rms, blowing: m.overSince > 0 && now - m.overSince > 150, threshold };
  }

  stopMic() {
    this.micWanted = false;
    try {
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
    } catch (e) {}
    if (!this.mic) return;
    this.mic.stream.getTracks().forEach((t) => t.stop());
    this.mic = null;
  }
}
