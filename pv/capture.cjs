// パチ盛り！の PV 用に、ゲーム画面を 1 コマずつ撮る（ブラウザの時計を止めて進める）
// node capture.cjs 出力フォルダ
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const OUT = process.argv[2] || path.join(__dirname, 'shots');
const URL = process.env.URL || 'http://127.0.0.1:8765/?debug';
const Q = +process.env.Q || 1, DSF = +process.env.DSF || 2;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 540, height: 960 }, deviceScaleFactor: DSF });
  const T0 = new Date('2026-12-17T20:00:00').getTime();
  await ctx.clock.install({ time: T0 });
  await ctx.clock.pauseAt(T0 + 1000);
  // requestAnimationFrame は自分で回す（1 コマ = 1 回）
  await ctx.addInitScript(() => {
    let q = [], id = 0;
    window.requestAnimationFrame = (cb) => { q.push([++id, cb]); return id; };
    window.cancelAnimationFrame = (i) => { q = q.filter((e) => e[0] !== i); };
    window.__flushRaf = () => { const cur = q; q = []; const now = performance.now(); for (const [, cb] of cur) { try { cb(now); } catch (e) { console.error('raf', e && e.stack); } } };
    // CSS のアニメーションも、止めた時計に合わせて進める
    window.__syncAnims = () => {
      const now = performance.now();
      for (const a of document.getAnimations()) {
        if (a.__t0 == null) { a.__t0 = now; a.pause(); }
        a.currentTime = now - a.__t0;
      }
    };
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => log('PAGEERROR', e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/GPU stall|GL Driver|WebGL/.test(m.text())) log('CONSOLE', m.text()); });
  await p.goto(URL);
  await p.waitForTimeout(1500);
  await p.evaluate(() => localStorage.removeItem('pachimori3d.best'));
  await p.reload();
  await p.waitForTimeout(1500);
  await p.clock.runFor(200);

  // ---- ページの中のボット ----
  await p.evaluate(async () => {
    const H = await import('/js/hand.js');
    const C = await import('/js/config.js');
    const P = window.__pachi, S = P.S;
    P.perf.checked = true;   // 画質を自動で下げない
    const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    // 目標の山（ふちから屋根の形に上がる）より低いところを選ぶ
    function choose(slope = 1.0) {
      const w = S.world, B = C.BOX;
      let best = null, bv = -1e9;
      for (let k = 0; k < 60; k++) {
        const lx = (rnd() * 2 - 1) * (B.w / 2 - 0.5), lz = (rnd() * 2 - 1) * (B.d / 2 - 0.5);
        const T = B.h + slope * Math.min(B.w / 2 + 0.2 - Math.abs(lx), B.d / 2 + 0.2 - Math.abs(lz));
        const y = H.supportY(w, w.bx + lx, w.bz + lz);
        const v = (T - y) + 0.3 * y;
        if (v > bv) { bv = v; best = [lx, lz]; }
      }
      return best;
    }
    const score = () => P.countBox().c;
    window.__bot = {
      // 前半：箱を大きく動かしながら注ぐ
      pour(on) {
        if (S.phase !== 'play') return;
        const t = S.t;
        S.pouring = on;
        S.fx = 0.82 * C.BOX_RANGE_X * Math.sin(t * 0.55);
        S.fz = 0.78 * C.BOX_RANGE_Z * Math.sin(t * 0.41 + 0.6);
      },
      score,
      // 後半：手を目標へなめらかに動かして置く（1 コマ = 1/30 秒）
      hb: null,
      plan: [],
      handFrame(dt) {
        if (S.phase !== 'hand') return;
        const h = S.hand;
        let b = this.hb;
        if (!b) {
          const nx = this.plan.length ? this.plan.shift() : { n: 5 };
          if (nx.n !== h.n) P.setHandN(nx.n, true);
          const to = nx.at || choose();
          b = this.hb = { t: 0, fx: h.x, fz: h.z, tx: clamp(to[0], -H.HAND_RANGE_X, H.HAND_RANGE_X), tz: clamp(to[1], -H.HAND_RANGE_Z, H.HAND_RANGE_Z), move: nx.move || 0.55, hold: nx.hold ?? 0.25, dropped: false };
        }
        b.t += dt;
        const k0 = Math.min(1, b.t / b.move), k = k0 * k0 * (3 - 2 * k0);
        h.x = b.fx + (b.tx - b.fx) * k; h.z = b.fz + (b.tz - b.fz) * k;
        if (!b.dropped && b.t >= b.move + b.hold && h.ready >= 1) { P.dropHand(); b.dropped = true; b.t2 = 0; }
        if (b.dropped) { b.t2 += dt; if (b.t2 > 0.12 && h.ready >= 1) this.hb = null; }
      },
      // 撮らずに手で盛り進める
      build(until) {
        const h = S.hand;
        let drops = 0;
        while (drops < 400) {
          const sc = score();
          if (sc >= until.score || S.spilled >= until.spill) break;
          const to = choose();
          if (h.n !== 5) P.setHandN(5, true);
          h.x = clamp(to[0], -H.HAND_RANGE_X, H.HAND_RANGE_X); h.z = clamp(to[1], -H.HAND_RANGE_Z, H.HAND_RANGE_Z);
          P.ff(0.3);
          P.dropHand();
          P.ff(H.refillTime(h.n) + 0.5);
          drops++;
        }
        this.clean();
        return { drops, score: score(), spilled: S.spilled };
      },
      // 撮らずに進めた間の吹き出し・お知らせを片づける
      clean() {
        document.getElementById('pops').textContent = '';
        const m = document.getElementById('msg'); m.className = ''; m.innerHTML = '';
        S.drops = []; S.spillPop = null;
        const sc = score();
        let idx = 0;
        for (let k = 0; k < C.RANKS.length; k++) if (sc >= C.RANKS[k][0]) idx = k;
        S.rankMax = idx; S.rankT = 0;
      },
    };
  });

  // ---- 撮影 ----
  let k = 0;
  async function tick() {
    k++;
    await p.clock.runFor(k % 3 === 0 ? 34 : 33);
    await p.evaluate(() => { __flushRaf(); __syncAnims(); });
  }
  async function shoot(name, n, before, stop) {
    const dir = path.join(OUT, name);
    fs.mkdirSync(dir, { recursive: true });
    let i = 0;
    n = Math.max(2, Math.round(n * (name === '08_tally' ? 1 : Q)));
    for (; i < n; i++) {
      if (before) await before(i);
      await tick();
      await p.screenshot({ path: path.join(dir, String(i).padStart(5, '0') + '.jpg'), type: 'jpeg', quality: 93 });
      if (stop && (await stop(i))) { i++; break; }
      if (i % 30 === 0) log(name, i, JSON.stringify(await p.evaluate(() => [__pachi.S.phase, __pachi.S.score, __pachi.S.spilled])));
    }
    log('done', name, i);
    return i;
  }
  const st = () => p.evaluate(() => ({ phase: __pachi.S.phase, score: __bot.score(), spilled: __pachi.S.spilled, t: +__pachi.S.t.toFixed(2) }));

  // 1. タイトル（ボタンなどを隠したきれいな画面）
  await p.addStyleTag({ content: '#startBtn,#howtoBtn,#muteBtn,#title .best{visibility:hidden!important}' });
  for (let i = 0; i < 30; i++) await tick();
  await shoot('01_title', 200);
  await p.evaluate(() => { const s = [...document.querySelectorAll('style')].pop(); s.remove(); });

  // 2. カウントダウン → 注ぎ始め
  await p.evaluate(() => { __pachi.startGame(); __pachi.ff(0.97); });
  await shoot('02_pour', 150, () => p.evaluate(() => __bot.pour(true)));
  log(JSON.stringify(await st()));

  // 3. 早回しで箱をいっぱいに（5 倍速）
  await shoot('03_fill', 260, () => p.evaluate(() => {
    for (let j = 0; j < 4; j++) { __bot.pour(true); __pachi.ff(1 / 30); }
    __bot.pour(true);
  }), () => p.evaluate(() => __bot.score() >= 468 || __pachi.S.spilled >= 5));
  await p.evaluate(() => { __pachi.S.pouring = false; });
  await shoot('03b_settle', 20);
  log(JSON.stringify(await st()));

  // 4. 手盛りへ切り替え
  await p.evaluate(() => __pachi.startShift());
  await shoot('04_shift', 100);

  // 5. 手で置く（いろいろな数・ふちでこぼす）
  await p.evaluate(() => {
    const B = { w: 12, d: 8 };
    __bot.plan = [
      { n: 15, move: 0.8, hold: 0.45 },
      { n: 8 },
      { n: 15, at: [3.2, B.d / 2 + 0.2], move: 0.7, hold: 0.35 },
      { n: 5 }, { n: 3 }, { n: 5 }, { n: 1, hold: 0.5 }, { n: 5 },
    ];
  });
  await shoot('05_hand', 320, () => p.evaluate(() => __bot.handFrame(1 / 30)));
  log(JSON.stringify(await st()));

  // 6. 撮らずに盛り進めて、600 玉の少し手前まで
  log('build1', JSON.stringify(await p.evaluate(() => { __bot.hb = null; return __bot.build({ score: 586, spill: 28 }); })));
  await p.evaluate(() => { __bot.plan = []; });
  await shoot('06_rank', 240, () => p.evaluate(() => __bot.handFrame(1 / 30)));
  log(JSON.stringify(await st()));

  // 7. こぼれの上限の手前まで盛る
  log('build2', JSON.stringify(await p.evaluate(() => { __bot.hb = null; const r = __bot.build({ score: 662, spill: 35 }); __pachi.ff(2); __bot.clean(); r.after = __bot.score(); r.sp2 = __pachi.S.spilled; return r; })));
  await shoot('07_hand2', 45, () => p.evaluate(() => __bot.handFrame(1 / 30)));

  // 8. 精算 → 計数機 → 結果
  await p.evaluate(() => __pachi.endGame('finish'));
  let rs = -1;
  await shoot('08_tally', 700, null, async (i) => {
    const ph = await p.evaluate(() => __pachi.S.phase);
    if (ph === 'result' && rs < 0) rs = i;
    return rs >= 0 && i - rs >= 190;
  });
  log('result starts at', rs, JSON.stringify(await p.evaluate(() => __pachi.S.final)));
  fs.writeFileSync(path.join(OUT, 'info.json'), JSON.stringify({ resultFrame: rs, final: await p.evaluate(() => __pachi.S.final) }, null, 1));
  await b.close();
})();
