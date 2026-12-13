// 音まわり（Web Audio）。BGM・効果音は assets/audio/ の mp3（「かなでる」で作ったもの）。

const FILES = {
  bgm_title: 'assets/audio/bgm_title.mp3',
  bgm_game: 'assets/audio/bgm_game.mp3',
  bgm_hand: 'assets/audio/bgm_hand.mp3',
  chin: 'assets/audio/se_chin.mp3',
  jara: 'assets/audio/se_jara.mp3',
  shake: 'assets/audio/se_shake.mp3',
  countdown: 'assets/audio/se_countdown.mp3',
  timeup: 'assets/audio/se_timeup.mp3',
  zannen: 'assets/audio/se_zannen.mp3',
  coin: 'assets/audio/se_coin.mp3',
  fanfare: 'assets/audio/se_fanfare.mp3',
  record: 'assets/audio/se_record.mp3',
  button: 'assets/audio/se_button.mp3',
  cursor: 'assets/audio/se_cursor.mp3',
  phase: 'assets/audio/se_phase.mp3',
  count: 'assets/audio/se_count.mp3',
  print: 'assets/audio/se_print.mp3',
  shutter: 'assets/audio/se_shutter.mp3',
  rankup: 'assets/audio/se_rankup.mp3',
};

// BGM のループの長さ（秒）。audio-src/build.mjs が書き出した値（ファイルの終わりには頭の 0.5 秒が足してある）
const LOOP = { bgm_title: 34.286, bgm_game: 28.235, bgm_hand: 38.4 };

export class Sound {
  constructor() {
    this.ctx = null;
    this.buf = {};
    this.muted = localStorage.getItem('pachimori.mute') === '1';
    this.bgm = null;       // { src, gain, name }
    this.bgmName = null;
    this.last = {};        // 鳴らしすぎ防止
    this.loading = null;
  }

  /** 最初のタップで呼ぶ（スマホは操作の中でしか音を出せない） */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 1;
      this.master.connect(this.ctx.destination);
      this.seBus = this.ctx.createGain();
      this.seBus.gain.value = 0.9;
      this.seBus.connect(this.master);
      this.bgmBus = this.ctx.createGain();
      this.bgmBus.gain.value = 0.42;
      this.bgmBus.connect(this.master);
      // iOS の無音スイッチ対策の一瞬の無音
      const b = this.ctx.createBuffer(1, 1, 22050);
      const s = this.ctx.createBufferSource();
      s.buffer = b; s.connect(this.ctx.destination); s.start(0);
      this.loading = this.loadAll();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.loading;
  }

  async loadAll() {
    const entries = Object.entries(FILES);
    // 効果音を先に、BGM はあと
    entries.sort((a, b) => (a[0].startsWith('bgm') ? 1 : 0) - (b[0].startsWith('bgm') ? 1 : 0));
    await Promise.all(entries.map(async ([k, url]) => {
      try {
        const res = await fetch(url);
        const ab = await res.arrayBuffer();
        this.buf[k] = await new Promise((ok, ng) => this.ctx.decodeAudioData(ab, ok, ng));
        if (k === this.wantBgm && !this.bgm) this.playBgm(k);
      } catch (e) { console.warn('音の読み込みに失敗', k, e); }
    }));
  }

  setMuted(m) {
    this.muted = m;
    localStorage.setItem('pachimori.mute', m ? '1' : '0');
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 1, this.ctx.currentTime, 0.02);
  }

  /** 効果音。opts: { vol, rate, pan, gap（同じ音の最短間隔・秒）, when } */
  play(name, opts = {}) {
    const ctx = this.ctx, b = this.buf[name];
    if (!ctx || !b || this.muted) return null;
    const now = ctx.currentTime;
    if (opts.gap && this.last[name] && now - this.last[name] < opts.gap) return null;
    this.last[name] = now;
    const src = ctx.createBufferSource();
    src.buffer = b;
    src.playbackRate.value = opts.rate ?? 1;
    const g = ctx.createGain();
    g.gain.value = opts.vol ?? 1;
    let node = g;
    if (opts.pan && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, opts.pan));
      g.connect(p); node = p;
    }
    src.connect(g);
    node.connect(this.seBus);
    src.start(now + (opts.when ?? 0));
    return src;
  }

  /** つなぎ目なしでくり返す BGM */
  playBgm(name, fade = 0.4) {
    this.wantBgm = name;
    if (!this.ctx) return;
    if (this.bgm && this.bgm.name === name) return;
    this.fadeOut(fade);
    const b = this.buf[name];
    if (!b) return; // 読み込み後に loadAll から鳴らす
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = b;
    // デコーダが頭に足す無音（mp3 の詰め物）を探して、ループの始まりをそこに合わせる
    const off = leadingSilence(b);
    src.loop = true;
    src.loopStart = off;
    src.loopEnd = Math.min(b.duration, off + (LOOP[name] || b.duration));
    const g = ctx.createGain();
    g.gain.value = 0;
    g.gain.setTargetAtTime(1, ctx.currentTime, fade / 3);
    src.connect(g); g.connect(this.bgmBus);
    src.start(ctx.currentTime, off);
    this.bgm = { src, gain: g, name };
  }

  stopBgm(fade = 0.4) {
    this.wantBgm = null;
    this.fadeOut(fade);
  }

  fadeOut(fade) {
    if (!this.bgm || !this.ctx) { this.bgm = null; return; }
    const { src, gain } = this.bgm;
    const t = this.ctx.currentTime;
    gain.gain.cancelScheduledValues(t);
    gain.gain.setValueAtTime(gain.gain.value, t);
    gain.gain.linearRampToValueAtTime(0, t + fade);
    try { src.stop(t + fade + 0.05); } catch (e) { /* もう止まっている */ }
    this.bgm = null;
  }

  /** BGM の速さ（残り時間が少ないときに少し速く） */
  bgmRate(r) {
    if (this.bgm) this.bgm.src.playbackRate.setTargetAtTime(r, this.ctx.currentTime, 0.3);
  }

  bgmVolume(v, t = 0.3) {
    if (this.bgmBus) this.bgmBus.gain.setTargetAtTime(0.42 * v, this.ctx.currentTime, t / 3);
  }

  suspend() { if (this.ctx && this.ctx.state === 'running') this.ctx.suspend(); }
  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); }
}

function leadingSilence(b) {
  const d = b.getChannelData(0);
  const lim = Math.min(d.length, Math.floor(b.sampleRate * 0.2));
  for (let i = 0; i < lim; i++) if (Math.abs(d[i]) > 2e-4) return i / b.sampleRate;
  return 0;
}
