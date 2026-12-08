// All sound is synthesised here: engine, wind, water, bells and chimes, gulls, and a quiet score.
import { clamp, mulberry32 } from './util.js';

const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

export class GameAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.rng = mulberry32(4242);
    this.musicT = 0;
    this.gullT = 6;
    this.chord = 0;
    this.started = false;
  }

  // Must be called from a user gesture.
  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    const master = (this.master = ctx.createGain());
    master.gain.value = 1.8;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 3; comp.attack.value = 0.01; comp.release.value = 0.3;
    master.connect(comp).connect(ctx.destination);
    this.analyser = ctx.createAnalyser();
    comp.connect(this.analyser);

    // reverb from a generated impulse
    const len = ctx.sampleRate * 3.2, ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (this.rng() * 2 - 1) * Math.pow(1 - i / len, 2.6);
    }
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = ir;
    const wet = ctx.createGain();
    wet.gain.value = 0.5;
    this.reverb.connect(wet).connect(master);

    // noise source shared by wind, water and bursts
    const nlen = ctx.sampleRate * 2, nb = ctx.createBuffer(1, nlen, ctx.sampleRate);
    const nd = nb.getChannelData(0);
    for (let i = 0; i < nlen; i++) nd[i] = this.rng() * 2 - 1;
    this.noiseBuf = nb;
    const loopNoise = () => { const s = ctx.createBufferSource(); s.buffer = nb; s.loop = true; s.start(); return s; };

    // engine: three detuned saws through a low-pass, chopped at the firing rate
    const eg = (this.engGain = ctx.createGain());
    eg.gain.value = 0;
    const ef = (this.engFilter = ctx.createBiquadFilter());
    ef.type = 'lowpass'; ef.frequency.value = 500; ef.Q.value = 0.8;
    const chop = (this.engChop = ctx.createGain());
    chop.gain.value = 0.7;
    this.engOsc = [1, 1.498, 2.01].map((mult, i) => {
      const o = ctx.createOscillator();
      o.type = i === 2 ? 'square' : 'sawtooth';
      const g = ctx.createGain();
      g.gain.value = [0.5, 0.26, 0.1][i];
      o.connect(g).connect(ef);
      o.start();
      return { o, mult };
    });
    const lfo = (this.engLfo = ctx.createOscillator());
    lfo.type = 'sawtooth';
    const lfoG = ctx.createGain();
    lfoG.gain.value = 0.32;
    lfo.connect(lfoG).connect(chop.gain);
    lfo.start();
    // exhaust rasp
    const en = loopNoise();
    const enf = (this.engNoiseFilter = ctx.createBiquadFilter());
    enf.type = 'bandpass'; enf.frequency.value = 240; enf.Q.value = 1.2;
    const eng2 = (this.engNoiseGain = ctx.createGain());
    eng2.gain.value = 0.25;
    en.connect(enf).connect(eng2).connect(chop);
    ef.connect(chop).connect(eg).connect(master);

    // wind
    const wn = loopNoise();
    const wf = (this.windFilter = ctx.createBiquadFilter());
    wf.type = 'bandpass'; wf.frequency.value = 600; wf.Q.value = 0.6;
    const wg = (this.windGain = ctx.createGain());
    wg.gain.value = 0;
    wn.connect(wf).connect(wg).connect(master);

    // water rushing under the floats
    const hn = loopNoise();
    const hf = ctx.createBiquadFilter();
    hf.type = 'highpass'; hf.frequency.value = 1800;
    const hg = (this.waterGain = ctx.createGain());
    hg.gain.value = 0;
    hn.connect(hf).connect(hg).connect(master);

    // the sea itself, slow and low
    const sn = loopNoise();
    const sf = ctx.createBiquadFilter();
    sf.type = 'lowpass'; sf.frequency.value = 420;
    const sg = (this.seaGain = ctx.createGain());
    sg.gain.value = 0.05;
    sn.connect(sf).connect(sg).connect(master);

    // music bus
    this.music = ctx.createGain();
    this.music.gain.value = 0.68;
    this.music.connect(master);
    this.music.connect(this.reverb);
    this.sfx = ctx.createGain();
    this.sfx.gain.value = 0.8;
    this.sfx.connect(master);
    this.sfx.connect(this.reverb);
  }

  // output level (RMS), for tests
  level() {
    if (!this.analyser) return 0;
    const d = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(d);
    let e = 0;
    for (const v of d) e += v * v;
    return Math.sqrt(e / d.length);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : 1.8, this.ctx.currentTime, 0.05);
    return this.muted;
  }

  tone(freq, { t = 0, dur = 1, type = 'sine', gain = 0.2, attack = 0.005, bus = this.sfx, detune = 0, slideTo = null } = {}) {
    const ctx = this.ctx, t0 = ctx.currentTime + t;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0); o.detune.value = detune;
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(bus);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }

  burst({ t = 0, dur = 0.5, gain = 0.4, from = 3000, to = 300, type = 'lowpass', q = 0.7 } = {}) {
    const ctx = this.ctx, t0 = ctx.currentTime + t;
    const s = ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    s.playbackRate.value = 0.8 + this.rng() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(from, t0);
    f.frequency.exponentialRampToValueAtTime(Math.max(40, to), t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(f).connect(g).connect(this.sfx);
    s.start(t0, this.rng() * 1.2); s.stop(t0 + dur + 0.05);
  }

  // a struck bell: a few inharmonic partials
  bell(freq, gain = 0.25, t = 0, dur = 3.5) {
    const parts = [[1, 1], [2.0, 0.5], [2.76, 0.35], [5.4, 0.18], [8.93, 0.08]];
    for (const [m, a] of parts) this.tone(freq * m, { t, dur: dur / Math.sqrt(m), gain: gain * a, attack: 0.003 });
  }

  gull() {
    const n = 2 + Math.floor(this.rng() * 3);
    const base = 900 + this.rng() * 500;
    for (let i = 0; i < n; i++) {
      const t = i * (0.28 + this.rng() * 0.08);
      this.tone(base * 1.5, { t, dur: 0.24, type: 'triangle', gain: 0.022, attack: 0.03, slideTo: base * (0.82 + this.rng() * 0.1), bus: this.sfx });
      this.tone(base * 3.02, { t, dur: 0.2, type: 'sine', gain: 0.008, attack: 0.03, slideTo: base * 1.7, bus: this.sfx });
    }
  }

  onEvent(ev, sim) {
    if (!this.ctx) return;
    switch (ev.type) {
      case 'gate': {
        const notes = [74, 78, 81, 86];
        const k = (sim.gatesHit - 1) % 3;
        this.tone(midi(notes[k]), { dur: 1.2, gain: 0.14, type: 'triangle' });
        this.tone(midi(notes[k + 1]), { t: 0.09, dur: 1.4, gain: 0.12, type: 'sine' });
        break;
      }
      case 'drop':
        this.burst({ dur: 0.35, gain: 0.2, from: 900, to: 2600, type: 'bandpass', q: 2 });
        this.tone(180, { dur: 0.12, gain: 0.15, type: 'triangle', slideTo: 90 });
        break;
      case 'delivered': {
        const f = midi(ev.grade === 'bullseye' ? 74 : ev.grade === 'good' ? 71 : 69);
        this.tone(110, { dur: 0.25, gain: 0.3, slideTo: 60 });
        this.bell(f, 0.22, 0.12);
        if (ev.grade !== 'ok') this.bell(f * 1.5, 0.16, 0.5);
        if (ev.grade === 'bullseye') this.bell(f * 2, 0.14, 0.88);
        break;
      }
      case 'miss':
        this.burst({ dur: 0.5, gain: 0.3, from: 2500, to: 400 });
        this.tone(196, { t: 0.1, dur: 0.5, gain: 0.1, type: 'triangle', slideTo: 147 });
        break;
      case 'splash':
        this.burst({ dur: 0.7 * ev.strength + 0.2, gain: 0.35 * Math.min(1, ev.strength), from: 4000, to: 500 });
        break;
      case 'crash':
        this.burst({ dur: 1.1, gain: 0.7, from: 2200, to: 90 });
        this.tone(70, { dur: 0.7, gain: 0.5, slideTo: 32 });
        break;
      case 'liftoff':
        this.tone(midi(62), { dur: 2.5, gain: 0.05, type: 'triangle', bus: this.music, attack: 0.6 });
        this.tone(midi(69), { t: 0.3, dur: 2.5, gain: 0.05, type: 'triangle', bus: this.music, attack: 0.6 });
        break;
      case 'landed':
        [62, 66, 69, 74, 78].forEach((n, i) => this.bell(midi(n), 0.14, 0.4 + i * 0.5, 5));
        break;
    }
  }

  update(sim, dt) {
    const ctx = this.ctx;
    if (!ctx) return;
    const p = sim.plane, now = ctx.currentTime;
    const set = (param, v, tc = 0.08) => param.setTargetAtTime(v, now, tc);
    const playing = sim.phase !== 'title';
    const alive = p.crashed <= 0;

    // engine
    const rpm = alive ? 0.25 + p.throttle * 0.75 : 0.1;
    const load = clamp(p.pitch * 0.6 + (p.gload - 1) * 0.12, -0.2, 0.3);
    const f0 = 46 + rpm * 44 - load * 10 + clamp((p.speed - 44) * 0.25, -4, 6);
    for (const { o, mult } of this.engOsc) set(o.frequency, f0 * mult, 0.12);
    set(this.engLfo.frequency, f0 / 2, 0.12);
    set(this.engFilter.frequency, 260 + rpm * 900 + load * 500, 0.15);
    set(this.engNoiseFilter.frequency, 160 + rpm * 260, 0.15);
    set(this.engGain.gain, (sim.phase === 'ending' ? Math.max(0, 0.12 - sim.endTimer * 0.03) : 0.1 + rpm * 0.13) * (alive ? 1 : 0.3), 0.2);

    // wind and water
    const v = clamp(p.speed / 70, 0, 1.2);
    set(this.windGain.gain, playing ? v * v * 0.2 * (p.onWater ? 0.5 : 1) : 0.0, 0.3);
    set(this.windFilter.frequency, 350 + v * 900 + Math.abs(p.roll) * 200, 0.3);
    set(this.waterGain.gain, p.onWater && alive ? clamp(p.speed / 30, 0, 1) * 0.16 : 0, 0.12);
    set(this.seaGain.gain, 0.03 + clamp(1 - p.y / 150, 0, 1) * 0.07, 0.5);

    // gulls now and then, when low
    this.gullT -= dt;
    if (this.gullT <= 0) {
      this.gullT = 5 + this.rng() * 11;
      if (p.y < 160 && sim.tod < 0.85) this.gull();
    }

    // score: slow pads moving through four chords, a plucked note now and then; it darkens with the light
    this.musicT -= dt;
    if (this.musicT <= 0 && playing) {
      const dusk = sim.tod > 0.6;
      const chords = dusk
        ? [[50, 57, 62, 65, 69], [46, 53, 58, 62, 65], [48, 55, 60, 64, 67], [45, 52, 57, 60, 64]]
        : [[50, 57, 62, 66, 69], [47, 54, 59, 62, 66], [43, 50, 55, 59, 62], [45, 52, 57, 61, 64]];
      const ch = chords[this.chord % 4];
      this.chord++;
      const len = 9;
      this.musicT = len - 1.5;
      for (const n of ch) {
        this.tone(midi(n), { dur: len, gain: 0.028, type: 'triangle', attack: 2.5, bus: this.music, detune: (this.rng() - 0.5) * 10 });
        this.tone(midi(n + 12), { dur: len, gain: 0.009, type: 'sine', attack: 3.5, bus: this.music, detune: (this.rng() - 0.5) * 14 });
      }
      const scale = ch.slice(1).map((n) => n + 24);
      let t = 0.5 + this.rng() * 1.5;
      for (let i = 0; i < 4; i++) {
        if (this.rng() < 0.7) this.tone(midi(scale[Math.floor(this.rng() * scale.length)]), { t, dur: 2.6, gain: 0.03, type: 'sine', attack: 0.01, bus: this.music });
        t += 1.2 + this.rng() * 1.6;
      }
    }
  }
}
