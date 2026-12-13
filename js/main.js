// パチ盛り！ 本体：画面の切り替え・操作・ゲームの進行（3D 版）
import { World, R } from './physics3d.js';
import { Scene3D } from './scene3d.js';
import { Sound } from './audio.js';
import {
  BOX, BOX_HALF_W, BOX_HALF_D, FLOOR_Y, SPOUT, BOX_RANGE_X, BOX_RANGE_Z,
  HAND_MAX, HAND_START, SPILL_LIMIT, CM_PER_UNIT, PULL_Z, RANKS, rankOf,
} from './config.js';
import { HAND_RANGE_X, HAND_RANGE_Z, HAND_OFFSETS, planDrop, dropBalls, handWobble, refillTime } from './hand.js';
import { COUNTER, TALLY, tiltAngle, backAngle, shakeAngle, catchBalls, clearFootprint } from './tally.js';
import { drawSeg } from './seg7.js';

const $ = (id) => document.getElementById(id);
const stage = document.body;
const MAX_BALLS = 1400;
const view = new Scene3D($('cv'), MAX_BALLS);
const snd = new Sound();
const STEP = 1 / 60;

const ui = {
  hud: $('hud'), score: $('hudScore'), heapH: $('hudHeight'), spill: $('hudSpill'), spillMax: $('hudSpillMax'), spillBar: $('spillBar'),
  spillBox: document.querySelector('.hud-spill'),
  map: $('map'),
  toHand: $('toHandBtn'), finishBtn: $('finishBtn'),
  msg: $('msg'), hint: $('hint'),
  title: $('title'), howto: $('howto'), result: $('result'),
  best: $('bestScore'), bestRank: $('bestRank'),
  resHead: $('resHead'), resScore: $('resScore'), resRank: $('resRank'), resComment: $('resComment'), resNew: $('resNew'),
  resHeight: $('resHeight'), resSpill: $('resSpill'), resBest: $('resBest'),
  mute: $('muteBtn'),
  phaseTag: $('phaseTag'),
  handbar: $('handbar'), handN: $('handN'), handMinus: $('handMinus'), handPlus: $('handPlus'),
  tally: $('tally'), tallyLed: $('tallyLed'), tallyLamp: $('tallyLamp'), tallyState: $('tallyState'), tallySkip: $('tallySkip'),
  receipt: $('receipt'), rcDate: $('rcDate'), rcBalls: $('rcBalls'), rcHeight: $('rcHeight'), rcSpill: $('rcSpill'), rcRank: $('rcRank'),
  rankBar: $('rankBar'), scoreBox: document.querySelector('.hud-score'), toast: $('toast'), pops: $('pops'),
  resPhoto: $('resPhoto'), resPhotoImg: $('resPhotoImg'),
  photoView: $('photoView'), photoBig: $('photoBig'), photoPost: $('photoPost'), photoSave: $('photoSave'), photoClose: $('photoClose'),
  flash: $('flash'), confetti: $('confetti'),
};
const FONT = '"Hiragino Maru Gothic ProN", "Hiragino Sans", "Yu Gothic", "Meiryo", "Noto Sans JP", sans-serif';
ui.spillMax.textContent = `/${SPILL_LIMIT}`;
document.querySelectorAll('[data-spill-limit]').forEach((e) => { e.textContent = SPILL_LIMIT; });
document.querySelectorAll('[data-hand-max]').forEach((e) => { e.textContent = HAND_MAX; });
const HINT_POUR = '押すと玉が出る ／ 押したままスライドでドル箱が動く<br>いっぱいになったら「手盛りへ ▶」';
const HINT_HAND = 'スライドで手を動かす ／ 指を離すと玉を置く';
const SHIFT_TIME = 2.4;   // 前半から後半へ切り替わる間（秒）

const S = {
  phase: 'title',
  world: null,
  t: 0,
  camMode: 'pour',
  pouring: false, pourHeld: 0, pourAcc: 0, jaraT: 0,
  fx: 0, fz: 0,          // 指で決めた箱の位置
  tx: 0, tz: 0, vx: 0, vz: 0, // 実際に動かす箱の位置と速さ
  lastBv: [0, 0],
  spilled: 0, score: 0, height: 0, landY: 0,
  lever: 0, shake: 0,
  settleFrames: 0, final: null,
  keys: new Set(),
  shown: {},
  demoT: 0,
  mapT: 0,
  // 後半の手（位置は箱の中心から）
  hand: { x: 0, z: 0, n: HAND_START, ready: 1, t: 0, y: 0, open: 0, queued: false, plan: null, pts: [], placed: 0, drops: 0 },
};

// ---------- 画面の大きさ ----------
let U = 1;
function resize() {
  const vw = window.innerWidth, vh = window.innerHeight;
  // UI は 360×640 の枠を基準に拡大縮小（3D は画面いっぱい）
  U = Math.min(vw / 360, vh / 640);
  document.documentElement.style.setProperty('--u', `${U}px`);
  view.resize(vw, vh);
}
window.addEventListener('resize', resize);
resize();

// ---------- 記録 ----------
const BEST_KEY = 'pachimori3d.best';
function loadBest() {
  try { return JSON.parse(localStorage.getItem(BEST_KEY)) || { score: 0, height: 0 }; } catch (e) { return { score: 0, height: 0 }; }
}
function saveBest(b) { try { localStorage.setItem(BEST_KEY, JSON.stringify(b)); } catch (e) { /* 保存できない環境 */ } }
function showBest() {
  const b = loadBest();
  ui.best.textContent = b.score ? b.score : '-';
  ui.bestRank.textContent = b.score ? `【${rankOf(b.score)[1]}】` : '';
}

// ---------- 世界 ----------
function newWorld() {
  return new World({ box: BOX, floorY: FLOOR_Y, max: MAX_BALLS });
}

function setPhase(p) {
  S.phase = p; S.t = 0;
  ui.title.hidden = p !== 'title';
  ui.howto.hidden = p !== 'howto';
  ui.result.hidden = p !== 'result';
  if (p !== 'result') ui.photoView.hidden = true;
  ui.hud.hidden = !(p === 'countdown' || p === 'play' || p === 'shift' || p === 'hand' || p === 'settle');
  ui.handbar.hidden = !(p === 'shift' || p === 'hand');
  ui.toHand.hidden = p !== 'play';
  ui.finishBtn.hidden = p !== 'hand';
  ui.tally.hidden = p !== 'tally';
  ui.tallySkip.hidden = p !== 'tally';
  ui.finishBtn.classList.remove('confirm');
  ui.finishBtn.textContent = '精算する';
  if (p === 'countdown' || p === 'play') ui.phaseTag.textContent = '前半 出玉タイム';
  else if (p === 'shift' || p === 'hand') ui.phaseTag.textContent = '後半 手盛りタイム';
  ui.phaseTag.classList.toggle('hand', p === 'shift' || p === 'hand');
}

function resetBox() {
  S.fx = S.fz = S.tx = S.tz = S.vx = S.vz = 0;
  S.world.bx = S.world.bz = S.world.bxT = S.world.bzT = 0;
}

function toTitle() {
  S.camMode = 'pour';
  S.tally = null;
  setPhase('title');
  S.world = newWorld();
  resetBox();
  S.demoT = 0;
  showBest();
  ui.msg.className = ''; ui.msg.innerHTML = '';
  ui.hint.hidden = true;
  if (snd.ctx) { snd.bgmRate(1); snd.playBgm('bgm_title'); }
}

function startGame() {
  snd.unlock();
  snd.play('button', { vol: 0.6 });
  S.world = newWorld();
  resetBox();
  S.camMode = 'pour';
  S.spilled = 0; S.score = 0; S.height = 0;
  Object.assign(S.hand, { x: 0, z: 0, ready: 1, t: 0, open: 0, queued: false, placed: 0, drops: 0 });
  setHandN(S.hand.n, true);
  S.pouring = false; S.pourHeld = 0; S.pourAcc = 0;
  S.settleFrames = 0; S.final = null; S.shown = {}; S.tally = null;
  S.rankMax = 0; S.rankT = 0; S.bestT = 0; S.bestDone = false; S.bestAtStart = loadBest().score || 0;
  S.drops = []; S.spillPop = null; S.photo = null; S.photoFile = null;
  ui.pops.textContent = '';
  S.everPoured = false;
  setPhase('countdown');
  snd.stopBgm(0.3);
  snd.bgmRate(1);
  snd.play('countdown', { vol: 0.9 });
  ui.hint.innerHTML = HINT_POUR;
  ui.hint.classList.remove('low');
  ui.hint.hidden = false;
  updateHud(true);
}

function beginPlay() {
  setPhase('play');
  snd.playBgm('bgm_game', 0.1);
  flash('スタート！');
  // カウントダウン中から押していたら、そのまま出す
  if (ptr) { S.pouring = true; S.pourAcc = 1; }
}

// 前半 → 後半：玉を止め、カメラを箱に寄せ、手を出す
function startShift() {
  if (S.phase !== 'play') return;
  snd.play('button', { vol: 0.6 });
  setPhase('shift');
  S.pouring = false;
  S.camMode = 'hand';
  snd.stopBgm(0.5);
  snd.bgmRate(1);
  snd.play('phase', { vol: 0.8 });
  stay('<span class="s">手盛りタイム！</span><small>手で玉をつかんで、高く盛ろう</small>');
  ui.hint.hidden = true;
  const h = S.hand;
  h.x = 0; h.z = 0; h.ready = 0; h.t = 0; h.open = 1; h.queued = false;
  S.pull = { x0: S.tx, z0: S.tz };
  updateHud(true);
}

// 箱をそっと手前へ引き出す（ゆっくり加速・ゆっくり止まる）
function pullBox() {
  const k0 = Math.min(1, S.t / (SHIFT_TIME - 0.3));
  const k = k0 * k0 * (3 - 2 * k0);
  const nx = S.pull.x0 * (1 - k), nz = S.pull.z0 + (PULL_Z - S.pull.z0) * k;
  S.vx = (nx - S.tx) * 60; S.vz = (nz - S.tz) * 60;
  S.tx = S.fx = nx; S.tz = S.fz = nz;
  S.world.bxT = nx; S.world.bzT = nz;
}

function beginHand() {
  setPhase('hand');
  ui.msg.className = ''; ui.msg.innerHTML = '';
  flash('スタート！');
  snd.playBgm('bgm_hand', 0.4);
  ui.hint.textContent = HINT_HAND;
  ui.hint.classList.add('low');
  ui.hint.hidden = false;
}

function endGame(reason) {
  if (S.phase !== 'play' && S.phase !== 'shift' && S.phase !== 'hand') return;
  setPhase('settle');
  S.pouring = false;
  S.endReason = reason;
  snd.stopBgm(0.6);
  if (reason === 'spill') { snd.play('zannen', { vol: 0.8 }); stay('こぼしすぎ！<small>集計中…</small>'); }
  else { snd.play('timeup', { vol: 0.8 }); stay('精算！<small>集計中…</small>'); }
  ui.hint.hidden = true;
}

function heightOf(top) { return top == null ? 0 : Math.max(0, (top + R - BOX.h) * CM_PER_UNIT); }

function finish() {
  const { c, top } = countBox(true);
  const height = heightOf(top);
  const best = loadBest();
  const isNew = c > best.score;
  S.final = { score: c, height, spilled: S.spilled, isNew, best: Math.max(c, best.score) };
  if (isNew) saveBest({ score: c, height: Math.max(height, best.height || 0) });
  else if (height > (best.height || 0)) saveBest({ ...best, height });
  ui.msg.className = ''; ui.msg.innerHTML = '';
  takePhoto(top == null ? 0 : top + R);
  startTally();
}

// ---------- 記念写真 ----------
// 数える前に、盛った山を斜め上から 1 枚撮る（結果画面に貼り、画像つきでシェアできる）
function takePhoto(heapTop) {
  S.photo = null; S.photoFile = null;
  try {
    const shot = view.snapshot(S.world, heapTop);
    const c = composePhoto(shot, S.final);
    S.photo = c.toDataURL('image/jpeg', 0.88);
    c.toBlob((b) => {
      if (b) S.photoFile = new File([b], `pachimori_${S.final.score}.jpg`, { type: 'image/jpeg' });
    }, 'image/jpeg', 0.88);
  } catch (e) { S.photo = null; }
  ui.flash.classList.remove('go'); void ui.flash.offsetWidth; ui.flash.classList.add('go');
  snd.play('shutter', { vol: 0.8 });
}

function composePhoto(shot, f) {
  const N = shot.width, c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d');
  const k = N / 1080;
  g.drawImage(shot, 0, 0);
  // 周りを少し暗く・下に帯
  let gr = g.createRadialGradient(N / 2, N * 0.42, N * 0.3, N / 2, N / 2, N * 0.78);
  gr.addColorStop(0, 'rgba(10,2,20,0)'); gr.addColorStop(1, 'rgba(10,2,20,0.55)');
  g.fillStyle = gr; g.fillRect(0, 0, N, N);
  gr = g.createLinearGradient(0, N * 0.62, 0, N);
  gr.addColorStop(0, 'rgba(12,4,20,0)'); gr.addColorStop(0.42, 'rgba(12,4,20,0.8)'); gr.addColorStop(1, 'rgba(12,4,20,0.94)');
  g.fillStyle = gr; g.fillRect(0, N * 0.62, N, N * 0.38);
  gr = g.createLinearGradient(0, 0, 0, N * 0.2);
  gr.addColorStop(0, 'rgba(12,4,20,0.7)'); gr.addColorStop(1, 'rgba(12,4,20,0)');
  g.fillStyle = gr; g.fillRect(0, 0, N, N * 0.2);
  g.textBaseline = 'alphabetic';
  // ロゴ
  g.save();
  g.translate(44 * k, 52 * k);
  g.rotate(-0.04);
  g.fillStyle = '#e0123a';
  roundRect(g, 0, 0, 330 * k, 44 * k, 22 * k); g.fill();
  g.fillStyle = '#fff'; g.font = `800 ${26 * k}px ${FONT}`; g.textAlign = 'center';
  g.fillText('ドル箱山盛りチャレンジ', 165 * k, 31 * k);
  g.restore();
  goldText(g, 'パチ盛り！', 44 * k, 160 * k, 100 * k, 'left');
  // 得点
  const sc = String(f.score);
  g.font = `900 ${200 * k}px ${FONT}`;
  const sw = g.measureText(sc).width;
  g.font = `900 ${72 * k}px ${FONT}`;
  const uw = g.measureText('玉').width;
  const x0 = (N - sw - uw - 12 * k) / 2;
  goldText(g, sc, x0, 900 * k, 200 * k, 'left');
  g.fillStyle = '#fff'; g.font = `900 ${72 * k}px ${FONT}`; g.textAlign = 'left';
  g.fillText('玉', x0 + sw + 12 * k, 900 * k);
  const r = rankOf(f.score);
  g.textAlign = 'center';
  g.font = `900 ${56 * k}px ${FONT}`;
  const rg = g.createLinearGradient(N * 0.3, 0, N * 0.7, 0);
  rg.addColorStop(0, '#ffe14d'); rg.addColorStop(0.5, '#ff7aa2'); rg.addColorStop(1, '#7ad7ff');
  g.fillStyle = rg;
  g.fillText(`【${r[1]}】`, N / 2, 984 * k);
  g.fillStyle = 'rgba(255,255,255,0.88)'; g.font = `700 ${32 * k}px ${FONT}`;
  g.fillText(`山の高さ ${f.height.toFixed(1)}cm　こぼれ ${f.spilled}玉`, N / 2, 1040 * k);
  // 日付
  const d = new Date(), p2 = (v) => String(v).padStart(2, '0');
  g.textAlign = 'right'; g.fillStyle = 'rgba(255,255,255,0.6)'; g.font = `700 ${24 * k}px ${FONT}`;
  g.fillText(`${d.getFullYear()}.${p2(d.getMonth() + 1)}.${p2(d.getDate())}`, N - 40 * k, 60 * k);
  // 自己ベストのはんこ
  if (f.isNew && f.score > 0) {
    g.save();
    g.translate(N - 180 * k, 150 * k);
    g.rotate(0.16);
    g.strokeStyle = '#ff2d55'; g.lineWidth = 8 * k; g.fillStyle = 'rgba(255,45,85,0.18)';
    roundRect(g, -150 * k, -48 * k, 300 * k, 96 * k, 16 * k); g.fill(); g.stroke();
    g.fillStyle = '#ff2d55'; g.textAlign = 'center'; g.font = `900 ${46 * k}px ${FONT}`;
    g.fillText('自己ベスト！', 0, 16 * k);
    g.restore();
  }
  return c;
}

function goldText(g, text, x, y, size, align) {
  g.save();
  g.font = `900 ${size}px ${FONT}`;
  g.textAlign = align;
  g.lineJoin = 'round';
  g.lineWidth = size * 0.12;
  g.strokeStyle = '#7a0a1c';
  g.strokeText(text, x, y + size * 0.05);
  g.strokeText(text, x, y);
  const gr = g.createLinearGradient(0, y - size * 0.85, 0, y);
  gr.addColorStop(0, '#fff6b0'); gr.addColorStop(0.4, '#ffd84a'); gr.addColorStop(0.75, '#ff9500'); gr.addColorStop(1, '#ff3d00');
  g.fillStyle = gr;
  g.fillText(text, x, y);
  g.restore();
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function openPhoto() {
  if (!S.photo) return;
  snd.play('button', { vol: 0.5 });
  ui.photoBig.src = S.photo;
  ui.photoView.hidden = false;
}

function savePhoto() {
  if (!S.photo) return;
  snd.play('button', { vol: 0.5 });
  const a = document.createElement('a');
  a.href = S.photoFile ? URL.createObjectURL(S.photoFile) : S.photo;
  a.download = `pachimori_${S.final ? S.final.score : 0}.jpg`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  if (S.photoFile) setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// ---------- 終わったあと：ドル箱を計数機に流し込んで数える ----------
const ease = (k) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));

function startTally() {
  const w = S.world;
  setPhase('tally');
  S.camMode = 'tally';
  ui.hint.hidden = true;
  clearFootprint(w, PULL_Z);
  let n0 = 0;
  for (let i = 0; i < w.n; i++) if (!w.tag[i]) n0++;
  S.tally = {
    stage: 'move', st: 0, x0: S.tx, z0: S.tz, bz: PULL_Z, n0, caught: 0,
    shown: 0, acc: 0, level: COUNTER.base, slide: 0, paper: 0, from: 0, busy: false, sndT: 0, pourT: 0,
  };
  S.tallyShown = -1;
  ui.receipt.style.transition = 'none';
  ui.receipt.style.height = '0px';
  void ui.receipt.offsetWidth;
  ui.receipt.style.transition = '';
  ui.tallyState.textContent = '計数中';
  drawTallyLed(0);
  snd.play('countdown', { vol: 0.5, rate: 1.4 });
}

function tallyStep(dt) {
  const T = S.tally, w = S.world, c = S.final.score;
  S.t += dt; T.st += dt;
  T.slide = Math.min(1, S.t / 0.9);
  if (T.stage === 'move') {
    // 箱を計数機の横（後半と同じ位置）へ
    const k = ease(S.t / TALLY.move);
    S.tx = S.fx = T.x0 * (1 - k); S.tz = S.fz = T.z0 + (PULL_Z - T.z0) * k;
    S.vx = S.vz = 0;
    w.bxT = S.tx; w.bzT = S.tz;
    if (S.t >= TALLY.tilt) {
      T.stage = 'tilt'; T.st = 0;
      w.noSleep = true; w.tallWalls = 6; w.wakeAll();
      snd.play('shake', { vol: 0.5, rate: 0.8 });
    }
  } else if (T.stage === 'tilt') {
    w.rzT = tiltAngle(T.st);
    if (T.st >= TALLY.tiltDur) { T.stage = 'hold'; T.st = 0; }
  } else if (T.stage === 'hold') {
    w.rzT = TALLY.angle + shakeAngle(T.st);
    let rem = 0;
    for (let i = 0; i < w.n; i++) if (!w.tag[i]) rem++;
    if (rem === 0 || T.st >= TALLY.holdMax) {
      // 箱の角に引っかかった玉は、数えたことにして片づける
      for (let i = w.n - 1; i >= 0; i--) if (!w.tag[i]) { w.remove(i); T.caught++; }
      T.stage = 'back'; T.st = 0; T.from = w.rz;
    }
  } else if (T.stage === 'back') {
    w.rzT = backAngle(T.st, T.from);
    if (T.st >= TALLY.backDur) { w.rz = w.rzT = 0; w.tallWalls = 0; w.noSleep = false; T.stage = 'count'; T.st = 0; }
  } else if (T.stage === 'count') {
    if (T.shown >= c && T.st > 0.35) { T.stage = 'print'; T.st = 0; printReceipt(); }
  } else if (T.stage === 'print') {
    T.paper = ease(T.st / 1.3);
    if (T.st >= 2.7) showResult();
  }
  // 表示：ホッパーに入った分だけ数える（最後は必ずスコアちょうどになる）
  const scaled = T.n0 ? Math.min(c, Math.round(T.caught * c / T.n0)) : c;
  const late = T.stage === 'back' || T.stage === 'count' || T.stage === 'print';
  const target = late ? c : scaled;
  const gap = target - T.shown;
  if (gap > 0) {
    T.acc += dt * Math.max(260, gap * 3.5);
    const add = Math.min(gap, Math.floor(T.acc));
    T.acc -= add; T.shown += add;
  } else T.acc = 0;
  T.busy = T.shown < target;
  // 数えきれていない玉が多いほど、ホッパーの中の山が高い
  const back = Math.max(0, scaled - T.shown);
  T.level += (COUNTER.base + Math.min(1.25, back / 110) - T.level) * Math.min(1, dt * 6);
  if (T.busy) {
    T.sndT -= dt;
    if (T.sndT <= 0) { T.sndT = 0.13; snd.play('count', { vol: 0.32 + Math.min(0.3, gap / 300), rate: 0.96 + Math.random() * 0.08 }); }
  }
}

// ホッパーに落ちた玉を数える（物理を進めたあと）
function tallyCatch(dt) {
  const T = S.tally;
  const got = catchBalls(S.world, T.bz, T.level);
  T.caught += got;
  T.pourT -= dt;
  if (got && T.pourT <= 0) {
    T.pourT = 0.11;
    snd.play('jara', { vol: Math.min(0.9, 0.25 + got * 0.08), rate: 0.85 + Math.random() * 0.2 });
  }
}

const LED_FONT = '"Hiragino Sans", "Yu Gothic", "Meiryo", "Noto Sans JP", sans-serif';
function drawTallyLed(v) {
  if (S.tallyShown === v) return;
  S.tallyShown = v;
  const cv = ui.tallyLed, g = cv.getContext('2d');
  g.fillStyle = '#0a0503'; g.fillRect(0, 0, cv.width, cv.height);
  g.fillStyle = 'rgba(255,120,60,0.75)';
  g.font = `900 30px ${LED_FONT}`;
  g.textBaseline = 'middle';
  g.fillText('玉数', 22, 75);
  drawSeg(g, v, 5, 112, 22, 106);
  g.fillText('玉', 540, 104);
}

function printReceipt() {
  const f = S.final, T = S.tally;
  const d = new Date();
  const p2 = (v) => String(v).padStart(2, '0');
  ui.rcDate.textContent = `${d.getFullYear()}/${p2(d.getMonth() + 1)}/${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
  ui.rcBalls.textContent = f.score;
  ui.rcHeight.textContent = f.height.toFixed(1);
  ui.rcSpill.textContent = f.spilled;
  ui.rcRank.textContent = `【${rankOf(f.score)[1]}】`;
  ui.receipt.style.height = `${ui.receipt.firstElementChild.offsetHeight}px`;
  ui.tallyState.textContent = '計数完了';
  T.busy = false;
  snd.play('print', { vol: 0.7 });
}

// 結果発表（計数を飛ばしたときもここへ）
function showResult() {
  if (S.phase !== 'tally') return;
  const w = S.world, T = S.tally, f = S.final, c = f.score;
  // まだ箱やホッパーの上にある玉は片づけて、箱をもとに戻す
  for (let i = w.n - 1; i >= 0; i--) if (!w.tag[i]) w.remove(i);
  w.rz = w.rzT = 0; w.tallWalls = 0; w.noSleep = false;
  Object.assign(T, { stage: 'done', shown: c, busy: false, slide: 1, paper: 1, level: COUNTER.base });
  setPhase('result');
  ui.resHead.textContent = S.endReason === 'spill' ? 'こぼしすぎで終了…' : '精算！ 結果は…';
  ui.resScore.textContent = '0';
  ui.resRank.textContent = '';
  ui.resComment.textContent = '';
  ui.resNew.hidden = true;
  ui.resHeight.textContent = `${f.height.toFixed(1)}cm`;
  ui.resSpill.textContent = `${f.spilled}玉`;
  ui.resBest.textContent = `${f.best}玉`;
  ui.resPhoto.hidden = !S.photo;
  if (S.photo) ui.resPhotoImg.src = S.photo;
  // 数え上げ（計数機で数えたあとなので短く）
  const dur = Math.min(1.2, 0.4 + c / 900);
  const t0 = performance.now();
  let lastShown = -1;
  const tick = () => {
    if (S.phase !== 'result') return;
    const k = Math.min(1, (performance.now() - t0) / 1000 / dur);
    const v = Math.round(c * (1 - Math.pow(1 - k, 2)));
    if (v !== lastShown) {
      ui.resScore.textContent = v;
      if (Math.floor(v / 25) !== Math.floor(lastShown / 25)) snd.play('coin', { vol: 0.3, rate: 1 + k * 0.5, gap: 0.05 });
      lastShown = v;
    }
    if (k < 1) requestAnimationFrame(tick);
    else {
      const r = rankOf(c);
      ui.resRank.textContent = `【${r[1]}】`;
      ui.resComment.textContent = r[2];
      snd.play('fanfare', { vol: 0.8 });
      if (f.isNew && c > 0) { ui.resNew.hidden = false; snd.play('record', { vol: 0.7, when: 1.2 }); }
      if ((f.isNew && c > 0) || c >= RANKS[3][0]) confetti(c >= RANKS[5][0] ? 260 : 160);
      setTimeout(() => { if (S.phase === 'result') snd.playBgm('bgm_title', 1.5); }, 2200);
    }
  };
  requestAnimationFrame(tick);
}

function skipTally() {
  if (S.phase !== 'tally' || S.t < 0.4) return;
  snd.play('button', { vol: 0.4 });
  showResult();
}

// ---------- 数える ----------
// 箱に乗っている玉（こぼれていない・箱の外のりの中・止まりかけ）
function countBox(all = false) {
  const w = S.world;
  const { n, x, y, z, tag } = w;
  const lx = BOX_HALF_W + R, lz = BOX_HALF_D + R;
  let c = 0, top = null;
  for (let i = 0; i < n; i++) {
    if (tag[i]) continue;
    if (Math.abs(x[i] - w.bx) > lx || Math.abs(z[i] - w.bz) > lz) continue;
    if (y[i] < 0 || y[i] > SPOUT.y - 1) continue;
    if (!all && !w.sleep[i] && w.speed(i) > 14) continue;
    c++;
    if (top == null || y[i] > top) top = y[i];
  }
  return { c, top };
}

// 玉が落ちる先（出口の真下）の高さ
function landHeight() {
  const w = S.world;
  const { n, x, y, z, tag } = w;
  let top = 0;
  for (let i = 0; i < n; i++) {
    if (tag[i] || y[i] > SPOUT.y - 1.2) continue;
    const dx = x[i] - SPOUT.x, dz = z[i] - SPOUT.z;
    if (dx * dx + dz * dz > 0.36) continue;
    if (!w.sleep[i] && w.speed(i) > 10) continue;
    if (y[i] + R > top) top = y[i] + R;
  }
  return top;
}

// ---------- 1 ステップ（1/60 秒） ----------
function spawnFree() {
  const w = S.world, { n, x, y, z } = w;
  for (let i = n - 1; i >= 0; i--) {
    const dy = y[i] - SPOUT.y;
    if (dy < 1.05 && dy > -1.05 && Math.abs(x[i] - SPOUT.x) < 1.05 && Math.abs(z[i] - SPOUT.z) < 1.05) return false;
  }
  return true;
}

function pourStep(dt, rateMax = 24) {
  const w = S.world;
  if (S.pouring) {
    S.pourHeld += dt;
    const rate = 8 + Math.min(1, S.pourHeld / 1.2) * (rateMax - 8);
    S.pourAcc += rate * dt;
    let guard = 3;
    while (S.pourAcc >= 1 && guard-- > 0) {
      if (!spawnFree()) break;
      const a = Math.random() * Math.PI * 2, r = Math.random() * 0.18;
      w.add(SPOUT.x + Math.cos(a) * r, SPOUT.y, SPOUT.z + Math.sin(a) * r, (Math.random() - 0.5) * 0.6, -25, (Math.random() - 0.5) * 0.6);
      S.pourAcc -= 1;
    }
    S.lever = Math.min(1, S.lever + dt * 10);
  } else {
    S.pourHeld = 0;
    S.pourAcc = 0;
    S.lever = Math.max(0, S.lever - dt * 6);
  }
}

// 箱は指の位置へ、速さと加速度に上限をつけてなめらかに動かす（重い箱を押す感じ）
const VMAX = 16, AMAX = 70, KP = 9;
function moveBox(dt) {
  for (const ax of ['x', 'z']) {
    const f = ax === 'x' ? S.fx : S.fz;
    const p = ax === 'x' ? S.tx : S.tz;
    let v = ax === 'x' ? S.vx : S.vz;
    const vd = clamp((f - p) * KP, -VMAX, VMAX);
    v += clamp(vd - v, -AMAX * dt, AMAX * dt);
    if (ax === 'x') { S.vx = v; S.tx = p + v * dt; } else { S.vz = v; S.tz = p + v * dt; }
  }
  S.world.bxT = S.tx; S.world.bzT = S.tz;
}

function step(dt) {
  const w = S.world;
  const playing = S.phase === 'play';
  const active = playing || S.phase === 'shift' || S.phase === 'hand';
  if (S.phase === 'countdown' || playing) {
    const kx = (S.keys.has('ArrowRight') || S.keys.has('d') ? 1 : 0) - (S.keys.has('ArrowLeft') || S.keys.has('a') ? 1 : 0);
    const kz = (S.keys.has('ArrowDown') || S.keys.has('s') ? 1 : 0) - (S.keys.has('ArrowUp') || S.keys.has('w') ? 1 : 0);
    if (kx) S.fx = clamp(S.fx + kx * 7 * dt, -BOX_RANGE_X, BOX_RANGE_X);
    if (kz) S.fz = clamp(S.fz + kz * 7 * dt, -BOX_RANGE_Z, BOX_RANGE_Z);
    if (S.keys.has(' ')) { if (playing && !S.pouring) { S.pouring = true; S.pourAcc = 1; S.keyPour = true; } }
    else if (S.keyPour) { S.pouring = false; S.keyPour = false; }
  }
  if (S.phase === 'title') demoStep(dt);
  if (S.phase === 'shift') pullBox(); else if (S.phase !== 'tally') moveBox(dt);

  if (playing) {
    pourStep(dt);
    if (S.pouring && !S.everPoured) { S.everPoured = true; ui.hint.hidden = true; }
  } else if (S.phase !== 'title') { S.pouring = false; pourStep(dt); }

  if (S.phase === 'shift' || S.phase === 'hand') handStep(dt);
  if (S.phase === 'tally') tallyStep(dt);

  w.step(dt);
  if (S.tally && (S.phase === 'tally' || S.phase === 'result')) tallyCatch(dt);

  // 箱を急に動かした
  const acc = Math.hypot(w.bvx - S.lastBv[0], w.bvz - S.lastBv[1]) / dt;
  S.lastBv = [w.bvx, w.bvz];
  if (S.phase !== 'title' && acc > 55 && S.score > 20) {
    snd.play('shake', { vol: Math.min(0.9, acc / 200), rate: 0.9 + Math.random() * 0.2, gap: 0.3 });
    S.shake = Math.max(S.shake, Math.min(3, acc / 60));
  }

  // こぼれた玉
  const { x, y, z, tag } = w;
  const lx = BOX_HALF_W + R * 0.3, lz = BOX_HALF_D + R * 0.3;
  for (let i = w.n - 1; i >= 0; i--) {
    if (!tag[i]) {
      if (w.rz !== 0 || w.tallWalls) {
        // 傾けている間は、床まで落ちた玉だけ
        if (y[i] < FLOOR_Y + R + 0.3) tag[i] = 1;
      } else if (y[i] < BOX.h - 0.2 && (Math.abs(x[i] - w.bx) > lx || Math.abs(z[i] - w.bz) > lz)) {
        tag[i] = 1;
        // 切り替え中（箱を引き出している間）にこぼれた分は数えない
        if (active && S.phase !== 'shift') onSpill(x[i], y[i], z[i]);
      }
    } else {
      w.age[i] += dt;
      if (w.age[i] > 7 || y[i] < FLOOR_Y - 3) w.remove(i);
    }
  }

  // 音
  if (S.phase !== 'title') {
    if (w.impacts) {
      const v = Math.min(1, 0.15 + w.impacts * 0.06) * Math.min(1, w.impactPow / 60);
      snd.play('chin', { vol: v * 0.8, rate: 0.85 + Math.random() * 0.5, pan: (w.impactX - view.camera.position.x) / 10, gap: 0.04 });
    }
    if (S.pouring) {
      S.jaraT -= dt;
      if (S.jaraT <= 0) {
        S.jaraT = 0.14 + Math.random() * 0.08;
        snd.play('jara', { vol: 0.25 + Math.min(1, S.pourHeld) * 0.3, rate: 0.9 + Math.random() * 0.25 });
      }
    }
  }

  // 時間
  if (S.phase === 'countdown') {
    S.t += dt;
    const k = Math.ceil(3 - S.t);
    if (k > 0 && S.shown.cd !== k) { S.shown.cd = k; flash(String(k)); }
    if (S.t >= 3) beginPlay();
  } else if (playing) {
    S.t += dt;
    // 箱の縁まで埋まったら「手盛りへ」ボタンを光らせる
    const full = S.score >= 440;
    if (full !== S.shown.full) { S.shown.full = full; ui.toHand.classList.toggle('ready', full); }
  } else if (S.phase === 'shift') {
    S.t += dt;
    if (S.t >= SHIFT_TIME) beginHand();
  } else if (S.phase === 'hand') {
    S.t += dt;
  } else if (S.phase === 'settle') {
    S.t += dt;
    let maxV = 0;
    for (let i = 0; i < w.n; i++) if (!tag[i]) maxV = Math.max(maxV, w.speed(i));
    S.settleFrames = maxV < 2.5 ? S.settleFrames + 1 : 0;
    if (S.t > 5 || (S.t > 1.2 && S.settleFrames > 20)) finish();
  }

  S.shake = Math.max(0, S.shake - dt * 10);
  if (S.spillPop) {
    const sp = S.spillPop;
    sp.t += dt;
    if (sp.t >= 0.25) {
      popAt(sp.x, sp.y + 0.6, sp.z, sp.n > 1 ? `こぼれ ×${sp.n}` : 'こぼれ', 'bad');
      buzz(30);
      S.spillPop = null;
    }
  }
  if (S.drops && S.drops.length && (S.phase === 'hand' || S.phase === 'settle')) checkDrops(dt);
}

// 置いた玉が落ち着いたら「+N」を出す（箱に残った数）
function checkDrops(dt) {
  const w = S.world;
  let map = null;
  for (let k = S.drops.length - 1; k >= 0; k--) {
    const d = S.drops[k];
    d.t += dt;
    if (d.t < 0.7 || (++d.tick % 6 && d.t < 3)) continue;
    if (!map) { map = new Map(); for (let i = 0; i < w.n; i++) map.set(w.id[i], i); }
    let kept = 0, moving = false;
    for (const id of d.ids) {
      const i = map.get(id);
      if (i === undefined || w.tag[i]) continue;
      kept++;
      if (!w.sleep[i] && w.speed(i) > 1.5) moving = true;
    }
    if (moving && d.t < 3) continue;
    S.drops.splice(k, 1);
    if (kept > 0) popAt(d.x, d.y + 0.8, d.z, `+${kept}`, kept === d.ids.length && kept >= 3 ? 'big' : '');
  }
}

let recentPops = [];
function popAt(x, y, z, text, cls = '') {
  const p = view.project(x, y, z);
  if (!p.ok) return;
  // 直前の吹き出しと重なるときは、少し上にずらす
  const now = performance.now(), gap = 26 * U;
  recentPops = recentPops.filter((q) => now - q.t < 600);
  let py = p.y;
  for (let k = 0; k < 6 && recentPops.some((q) => Math.abs(q.x - p.x) < gap * 2.4 && Math.abs(q.y - py) < gap); k++) py -= gap;
  recentPops.push({ x: p.x, y: py, t: now });
  const e = document.createElement('div');
  e.className = `pop ${cls}`;
  e.textContent = text;
  e.style.left = `${p.x}px`; e.style.top = `${py}px`;
  e.addEventListener('animationend', () => e.remove());
  ui.pops.appendChild(e);
  while (ui.pops.childElementCount > 24) ui.pops.firstElementChild.remove();
}

// スマホの振動（対応している端末だけ）
function buzz(ms) {
  if (snd.muted) return;
  try { navigator.vibrate?.(ms); } catch (e) { /* 対応していない */ }
}

// 称号到達・自己ベスト更新のお知らせ
function rankStep(dt) {
  const sc = S.score;
  let idx = 0;
  for (let k = 0; k < RANKS.length; k++) if (sc >= RANKS[k][0]) idx = k;
  if (idx > S.rankMax) {
    S.rankT += dt;
    if (S.rankT > 0.4) {
      S.rankMax = idx; S.rankT = 0;
      const next = RANKS[idx + 1];
      toast(`★【${RANKS[idx][1]}】到達！`, next ? `次は ${next[0]}玉で【${next[1]}】` : '最高の称号！', '');
      snd.play('rankup', { vol: 0.6 });
      ui.scoreBox.classList.remove('up'); void ui.scoreBox.offsetWidth; ui.scoreBox.classList.add('up');
    }
  } else S.rankT = 0;
  if (!S.bestDone && S.bestAtStart >= 100 && sc > S.bestAtStart) {
    S.bestT += dt;
    if (S.bestT > 0.5) {
      S.bestDone = true;
      toast('自己ベスト更新中！', `これまでのベスト ${S.bestAtStart}玉`, 'best');
      snd.play('rankup', { vol: 0.5, rate: 1.25 });
    }
  } else S.bestT = 0;
}

let toastTimer = 0;
function toast(main, sub, cls) {
  const t = ui.toast;
  t.innerHTML = '';
  t.append(main);
  if (sub) { const s2 = document.createElement('small'); s2.textContent = sub; t.append(s2); }
  t.className = cls;
  void t.offsetWidth;
  t.className = `${cls} go`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = ''; }, 2500);
}

// 紙吹雪（結果発表）
function confetti(count) {
  const cv = ui.confetti, g = cv.getContext('2d');
  const W = cv.width = innerWidth, H = cv.height = innerHeight;
  const cols = ['#ffd84a', '#ff3d6e', '#4ad7ff', '#7dff8a', '#ffffff', '#ff9a3c', '#c77dff'];
  const sz = Math.max(5, Math.min(W, H) / 70);
  const ps = Array.from({ length: count }, () => ({
    x: Math.random() * W, y: -Math.random() * H * 0.6 - 10,
    vx: (Math.random() - 0.5) * W * 0.15, vy: H * (0.18 + Math.random() * 0.22),
    r: Math.random() * 6.28, vr: (Math.random() - 0.5) * 10, s: sz * (0.6 + Math.random() * 0.8),
    c: cols[(Math.random() * cols.length) | 0], ph: Math.random() * 6.28,
  }));
  const t0 = performance.now();
  let last = t0;
  const tick = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000), el = (now - t0) / 1000;
    last = now;
    g.clearRect(0, 0, W, H);
    if (el > 5 || S.phase !== 'result') return;
    g.globalAlpha = el > 4 ? 5 - el : 1;
    for (const p of ps) {
      p.x += (p.vx + Math.sin(el * 3 + p.ph) * W * 0.06) * dt; p.y += p.vy * dt; p.r += p.vr * dt;
      g.save(); g.translate(p.x, p.y); g.rotate(p.r); g.scale(1, Math.cos(el * 6 + p.ph));
      g.fillStyle = p.c; g.fillRect(-p.s / 2, -p.s * 0.3, p.s, p.s * 0.6);
      g.restore();
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function onSpill(sx, sy, sz) {
  S.spilled++;
  // 吹き出し（続けてこぼれたらまとめる）
  const sp = S.spillPop;
  if (sp && sp.t < 0.25) sp.n++;
  else S.spillPop = { n: 1, x: sx, y: sy, z: sz, t: 0 };
  snd.play('cursor', { vol: 0.35, rate: 0.7 + Math.random() * 0.2, pan: (sx - view.camera.position.x) / 10, gap: 0.05 });
  ui.spillBox.classList.remove('flash'); void ui.spillBox.offsetWidth; ui.spillBox.classList.add('flash');
  if (S.spilled >= SPILL_LIMIT) endGame('spill');
}

// ---------- 後半：手 ----------
function handStep(dt) {
  const h = S.hand, w = S.world;
  h.t += dt;
  if (S.phase === 'hand') {
    const kx = (S.keys.has('ArrowRight') || S.keys.has('d') ? 1 : 0) - (S.keys.has('ArrowLeft') || S.keys.has('a') ? 1 : 0);
    const kz = (S.keys.has('ArrowDown') || S.keys.has('s') ? 1 : 0) - (S.keys.has('ArrowUp') || S.keys.has('w') ? 1 : 0);
    const sp = S.keys.has('Shift') ? 1.5 : 4.5;
    if (kx) h.x = clamp(h.x + kx * sp * dt, -HAND_RANGE_X, HAND_RANGE_X);
    if (kz) h.z = clamp(h.z + kz * sp * dt, -HAND_RANGE_Z, HAND_RANGE_Z);
  }
  // つかみ直し
  if (h.ready < 1) {
    h.ready = Math.min(1, h.ready + dt / refillTime(h.n));
    if (h.ready >= 1) {
      snd.play('jara', { vol: 0.12 + h.n * 0.012, rate: 1.4 - h.n * 0.02, gap: 0.1 });
      if (h.queued && S.phase === 'hand') { h.queued = false; dropHand(); }
    }
  }
  h.open = Math.max(0, h.open - dt * 2.5);
  // 今離したらどこに置かれるか（ふるえ込み）
  const [ox, oz] = handWobble(h.t, h.n);
  h.plan = planDrop(w, w.bx + h.x + ox, w.bz + h.z + oz, h.n, h.pts);
  const a = 1 - Math.exp(-dt * 14);
  h.y += (h.plan.top - h.y) * a;
  if (Math.abs(h.plan.top - h.y) > 3) h.y = h.plan.top;
}

function dropHand() {
  const h = S.hand;
  if (S.phase !== 'hand') return;
  if (h.ready < 1) { h.queued = true; return; }
  if (!h.plan) return;
  const w = S.world, n0 = w.n;
  const c = dropBalls(w, h.plan);
  h.placed += c; h.drops++;
  const ids = [];
  for (let i = n0; i < w.n; i++) ids.push(w.id[i]);
  if (ids.length) S.drops.push({ ids, t: 0, tick: 0, x: h.pts[0][0], y: h.plan.top, z: h.pts[0][1] });
  buzz(8);
  h.ready = 0; h.open = 1; h.queued = false;
  snd.play('chin', { vol: 0.25 + Math.min(0.5, c * 0.04), rate: 1.25 - Math.min(0.4, c * 0.025) });
  if (h.drops === 2) ui.hint.hidden = true;
}

function setHandN(n, silent = false) {
  const h = S.hand;
  n = clamp(Math.round(n), 1, HAND_MAX);
  if (n === h.n && !silent) return;
  h.n = n;
  ui.handN.textContent = n;
  ui.handMinus.disabled = n <= 1;
  ui.handPlus.disabled = n >= HAND_MAX;
  if (!silent) snd.play('cursor', { vol: 0.4, rate: 0.8 + n * 0.03 });
}

// タイトル画面の見本（自動で盛る）
function demoStep(dt) {
  S.demoT += dt;
  const t = S.demoT;
  S.fx = Math.sin(t * 0.6) * BOX_RANGE_X * 0.7;
  S.fz = Math.sin(t * 0.43) * BOX_RANGE_Z * 0.7;
  S.pouring = (t % 8) < 6;
  pourStep(dt, 16);
  if (S.world.n > 620) { const w = newWorld(); w.bx = w.bxT = S.tx; w.bz = w.bzT = S.tz; S.world = w; }
}

// ---------- 表示 ----------
function updateHud(force = false) {
  const sc = S.score, hh = S.height.toFixed(1), sp = S.spilled;
  if (force || S.shown.sc !== sc) {
    ui.score.textContent = sc; S.shown.sc = sc;
    // 次の称号までの進み具合
    let k = 0;
    while (k + 1 < RANKS.length && sc >= RANKS[k + 1][0]) k++;
    const lo = RANKS[k][0], hi = RANKS[k + 1] ? RANKS[k + 1][0] : lo;
    ui.rankBar.style.width = `${hi > lo ? Math.min(100, ((sc - lo) / (hi - lo)) * 100) : 100}%`;
  }
  if (force || S.shown.hh !== hh) { ui.heapH.textContent = hh; S.shown.hh = hh; }
  if (force || S.shown.sp !== sp) {
    ui.spill.textContent = sp; S.shown.sp = sp;
    ui.spillBar.style.width = `${Math.min(100, (sp / SPILL_LIMIT) * 100)}%`;
  }
}

// 上から見た箱の地図（高さで色分け）。出口の位置に十字。
const MAP_W = BOX.w, MAP_D = BOX.d;
const mapTop = new Float32Array(MAP_W * MAP_D);
function drawMap() {
  const cv = ui.map, g = cv.getContext('2d');
  const W = cv.width, H = cv.height;
  const w = S.world;
  mapTop.fill(-1);
  for (let i = 0; i < w.n; i++) {
    if (w.tag[i] || w.y[i] > SPOUT.y - 1.2) continue;
    if (!w.sleep[i] && w.speed(i) > 14) continue;
    const cx = Math.floor(w.x[i] - w.bx + MAP_W / 2), cz = Math.floor(w.z[i] - w.bz + MAP_D / 2);
    if (cx < 0 || cx >= MAP_W || cz < 0 || cz >= MAP_D) continue;
    const k = cz * MAP_W + cx;
    if (w.y[i] + R > mapTop[k]) mapTop[k] = w.y[i] + R;
  }
  g.clearRect(0, 0, W, H);
  const cw = W / MAP_W, ch = H / MAP_D;
  for (let cz = 0; cz < MAP_D; cz++) for (let cx = 0; cx < MAP_W; cx++) {
    const h = mapTop[cz * MAP_W + cx];
    g.fillStyle = h < 0 ? 'rgba(80,10,30,0.9)' : heightColor(h);
    g.fillRect(cx * cw + 0.5, cz * ch + 0.5, cw - 1, ch - 1);
  }
  g.strokeStyle = '#fff'; g.lineWidth = 2;
  if (S.camMode === 'hand') {
    // 手（つかんでいる玉の広がり）
    const h = S.hand;
    const sx = (h.x + MAP_W / 2) * cw, sz = (h.z + MAP_D / 2) * ch;
    const r = (HAND_OFFSETS.slice(0, h.n).reduce((m, o) => Math.max(m, Math.hypot(o[0], o[1])), 0) + 0.5) * cw;
    g.beginPath(); g.arc(sx, sz, r, 0, 7); g.stroke();
    g.fillStyle = '#fff'; g.beginPath(); g.arc(sx, sz, 2.5, 0, 7); g.fill();
  } else {
    // 出口（箱から見た位置）
    const sx = (SPOUT.x - w.bx + MAP_W / 2) * cw, sz = (SPOUT.z - w.bz + MAP_D / 2) * ch;
    g.beginPath(); g.arc(sx, sz, 5, 0, 7); g.stroke();
    g.beginPath(); g.moveTo(sx - 9, sz); g.lineTo(sx + 9, sz); g.moveTo(sx, sz - 9); g.lineTo(sx, sz + 9); g.stroke();
  }
  g.strokeStyle = 'rgba(255,255,255,0.6)'; g.lineWidth = 1.5; g.strokeRect(0.75, 0.75, W - 1.5, H - 1.5);
}
function heightColor(h) {
  // 縁より下：青→緑、縁より上：黄→赤
  const r = BOX.h;
  if (h <= r) {
    const k = Math.max(0, h / r);
    return `hsl(${220 - k * 100},75%,${35 + k * 15}%)`;
  }
  const k = Math.min(1, (h - r) / 3);
  return `hsl(${60 - k * 60},95%,${55 - k * 5}%)`;
}

let msgTimer = 0;
function flash(html) {
  ui.msg.innerHTML = html;
  ui.msg.className = '';
  void ui.msg.offsetWidth;
  ui.msg.className = 'show';
  clearTimeout(msgTimer);
}
function stay(html) {
  ui.msg.innerHTML = html;
  ui.msg.className = '';
  void ui.msg.offsetWidth;
  ui.msg.className = 'stay';
}

// ---------- ループ ----------
let last = performance.now(), acc = 0;
// 重い端末では画質を下げる
const perf = { frames: 0, time: 0, checked: false, low: false };
function frame(now) {
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.1) dt = 0.1;
  acc += dt;
  let steps = 0;
  while (acc >= STEP && steps < 3) { step(STEP); acc -= STEP; steps++; }
  if (steps === 3) acc = 0;
  const inGame = S.phase === 'play' || S.phase === 'settle' || S.phase === 'countdown' || S.phase === 'shift' || S.phase === 'hand';
  if (inGame || S.phase === 'title') {
    const { c, top } = countBox();
    if (inGame) {
      S.score = c; updateHud();
      if (S.phase === 'play' || S.phase === 'hand') rankStep(dt);
    }
    S.height = heightOf(top);
    S.heapTop = top == null ? 0 : top + R;
    S.landY = landHeight();
  }
  if (inGame) {
    S.mapT -= dt;
    if (S.mapT <= 0) { S.mapT = 0.12; drawMap(); }
  }
  const h = S.hand;
  view.update({
    world: S.world, lever: S.lever, phase: S.phase === 'settle' || S.phase === 'shift' || S.phase === 'hand' ? 'play' : S.phase,
    shake: S.shake, landY: S.landY, showMarker: S.phase === 'play' || S.phase === 'countdown',
    camMode: S.camMode, heapTop: S.heapTop,
    hand: (S.phase === 'shift' || S.phase === 'hand') && h.plan ? { pts: h.pts, top: h.y, n: h.n, ready: h.ready, open: h.open, x: S.world.bx + h.x, z: S.world.bz + h.z } : null,
    tally: S.tally ? { bz: S.tally.bz, slide: S.tally.slide, level: S.tally.level, shown: S.tally.shown, busy: S.tally.busy, paper: S.tally.paper, score: S.final ? S.final.score : 0 } : null,
  }, dt);
  if (S.phase === 'tally') {
    const T = S.tally;
    drawTallyLed(T.shown);
    const lamp = T.busy ? 'on' : T.stage === 'print' ? 'done' : '';
    if (ui.tallyLamp.className !== `tl-lamp ${lamp}`.trim()) ui.tallyLamp.className = `tl-lamp ${lamp}`.trim();
  }
  view.render();
  // 画質の自動調整（最初の 3 秒のゲーム中の平均で判断）
  if (!perf.checked && inGame) {
    perf.frames++; perf.time += dt;
    if (perf.time > 3) {
      perf.checked = true;
      if (perf.time / perf.frames > 1 / 40) { perf.low = true; view.setLowQuality(true); }
    }
  }
  requestAnimationFrame(frame);
}

// ---------- 操作 ----------
// 押すと玉が出る。押したまま動かすと箱が動く（横 → 左右、縦 → 手前・奥）
let ptr = null;
const DRAG = () => 13 / (360 * U);   // 画面の幅いっぱいなぞると 13 玉ぶん動く
const HAND_DRAG = () => 9 / (360 * U); // 後半の手は細かく動かせるように
stage.addEventListener('pointerdown', (e) => {
  if (e.target.closest('button, .screen, #handbar')) return;
  snd.unlock();
  if (S.phase === 'tally') { skipTally(); return; }
  if (S.phase !== 'play' && S.phase !== 'countdown' && S.phase !== 'hand') return;
  if (ptr) return;   // 2 本目の指は無視
  e.preventDefault();
  ptr = { id: e.pointerId, x: e.clientX, y: e.clientY, phase: S.phase };
  try { stage.setPointerCapture(e.pointerId); } catch (err) { /* 古いブラウザ */ }
  if (S.phase === 'play') { S.pouring = true; S.pourAcc = 1; }
});
stage.addEventListener('pointermove', (e) => {
  if (!ptr || e.pointerId !== ptr.id) return;
  const dx = e.clientX - ptr.x, dy = e.clientY - ptr.y;
  ptr.x = e.clientX; ptr.y = e.clientY;
  if (S.phase === 'shift') return;
  if (S.phase === 'hand') {
    if (ptr.phase !== 'hand') return;
    const k = HAND_DRAG(), h = S.hand;
    h.x = clamp(h.x + dx * k, -HAND_RANGE_X, HAND_RANGE_X);
    h.z = clamp(h.z + dy * k, -HAND_RANGE_Z, HAND_RANGE_Z);
    return;
  }
  const k = DRAG();
  S.fx = clamp(S.fx + dx * k, -BOX_RANGE_X, BOX_RANGE_X);
  S.fz = clamp(S.fz + dy * k, -BOX_RANGE_Z, BOX_RANGE_Z);
});
const up = (e) => {
  if (!ptr || e.pointerId !== ptr.id) return;
  const p = ptr;
  ptr = null;
  if (!S.keyPour) S.pouring = false;
  // 後半：指を離したら置く（後半に入ってから押した指だけ）
  if (e.type === 'pointerup' && p.phase === 'hand' && S.phase === 'hand') dropHand();
};
stage.addEventListener('pointerup', up);
stage.addEventListener('pointercancel', up);
stage.addEventListener('lostpointercapture', up);
// ホイールでつかむ数
window.addEventListener('wheel', (e) => {
  if (S.phase !== 'hand' && S.phase !== 'shift') return;
  e.preventDefault();
  setHandN(S.hand.n + (e.deltaY < 0 ? 1 : -1));
}, { passive: false });

window.addEventListener('keydown', (e) => {
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if ([' ', 'ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp'].includes(k)) e.preventDefault();
  if (e.repeat) return;
  S.keys.add(k);
  if ((k === 'Enter' || k === ' ') && (S.phase === 'title' || S.phase === 'result') && !e.target.closest?.('button')) startGame();
  if (k === 'Enter' && S.phase === 'play') { e.preventDefault(); startShift(); }
  if (k === 'Escape' && !ui.photoView.hidden) { ui.photoView.hidden = true; return; }
  if (k === 'Escape' && S.phase === 'hand') pressFinish();
  if ((k === 'Enter' || k === ' ' || k === 'Escape') && S.phase === 'tally') { e.preventDefault(); skipTally(); }
  if (S.phase === 'hand' || S.phase === 'shift') {
    if ((k === 'Enter' || k === ' ') && S.phase === 'hand') { e.preventDefault(); dropHand(); }
    else if (k === 'q' || k === '-' || k === '[') setHandN(S.hand.n - 1);
    else if (k === 'e' || k === '+' || k === '=' || k === ']') setHandN(S.hand.n + 1);
    else if (/^[0-9]$/.test(k)) setHandN(k === '0' ? 10 : +k);
  }
});
window.addEventListener('keyup', (e) => {
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  S.keys.delete(k);
});
window.addEventListener('blur', () => { S.keys.clear(); ptr = null; if (!S.keyPour) S.pouring = false; });

document.addEventListener('visibilitychange', () => {
  if (document.hidden) snd.suspend(); else snd.resume();
});

// ボタン
$('startBtn').addEventListener('click', startGame);
$('retryBtn').addEventListener('click', startGame);
$('howtoBtn').addEventListener('click', () => {
  snd.unlock(); snd.play('button', { vol: 0.5 }); snd.playBgm('bgm_title');
  setPhase('howto');
});
$('howtoClose').addEventListener('click', () => { snd.play('button', { vol: 0.5 }); setPhase('title'); });
$('toTitleBtn').addEventListener('click', () => { snd.play('button', { vol: 0.5 }); toTitle(); });
$('shareBtn').addEventListener('click', share);
ui.resPhoto.addEventListener('click', openPhoto);
ui.photoSave.addEventListener('click', savePhoto);
ui.photoPost.addEventListener('click', () => { snd.play('button', { vol: 0.5 }); postText(); });
ui.photoClose.addEventListener('click', () => { snd.play('button', { vol: 0.5 }); ui.photoView.hidden = true; });
ui.toHand.addEventListener('click', () => { snd.unlock(); startShift(); });
// 精算は 2 回押しで（うっかり押しても終わらないように）
let finishArm = 0;
function pressFinish() {
  if (S.phase !== 'hand') return;
  if (ui.finishBtn.classList.contains('confirm')) { clearTimeout(finishArm); endGame('finish'); return; }
  snd.play('cursor', { vol: 0.5 });
  ui.finishBtn.classList.add('confirm');
  ui.finishBtn.textContent = 'もう一度押すと精算';
  clearTimeout(finishArm);
  finishArm = setTimeout(() => { ui.finishBtn.classList.remove('confirm'); ui.finishBtn.textContent = '精算する'; }, 3000);
}
ui.finishBtn.addEventListener('click', pressFinish);
ui.mute.addEventListener('click', () => {
  snd.unlock();
  snd.setMuted(!snd.muted);
  ui.mute.classList.toggle('off', snd.muted);
  if (!snd.muted && !snd.bgm && S.phase !== 'tally' && S.phase !== 'settle') snd.playBgm(S.phase === 'play' ? 'bgm_game' : S.phase === 'hand' ? 'bgm_hand' : 'bgm_title');
});
ui.mute.classList.toggle('off', snd.muted);
// つかむ数のボタン（押し続けると続けて変わる）
for (const [btn, d] of [[ui.handMinus, -1], [ui.handPlus, 1]]) {
  let timer = 0;
  const stop = () => { clearTimeout(timer); clearInterval(timer); timer = 0; };
  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    snd.unlock();
    setHandN(S.hand.n + d);
    stop();
    timer = setTimeout(() => { timer = setInterval(() => setHandN(S.hand.n + d), 90); }, 350);
  });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) btn.addEventListener(ev, stop);
}
// タイトルでどこかを触ったら BGM を鳴らす
ui.title.addEventListener('pointerdown', () => { snd.unlock(); if (S.phase === 'title') snd.playBgm('bgm_title'); });

function shareText() {
  const f = S.final || { score: 0, height: 0, spilled: 0 };
  const r = rankOf(f.score);
  return `パチ盛り！でドル箱に ${f.score}玉 盛った！【${r[1]}】\n山の高さ ${f.height.toFixed(1)}cm ／ こぼれ ${f.spilled}玉\n#パチ盛り`;
}
function shareUrl() { return location.href.split('#')[0].split('?')[0]; }

// 画像つきでシェアできる端末はそのまま。できないとき（PC など）は写真を開いて「保存」「ポスト」を選べるように
function share() {
  snd.play('button', { vol: 0.5 });
  const file = S.photoFile;
  if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
    navigator.share({ files: [file], text: `${shareText()}\n${shareUrl()}` }).catch(() => {});
    return;
  }
  if (S.photo) { openPhoto(); return; }
  postText();
}

function postText() {
  const text = shareText(), url = shareUrl();
  if (navigator.share) navigator.share({ text, url }).catch(() => {});
  else window.open(`https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`, '_blank', 'noopener');
}

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

// オフライン用
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// 確認用（?debug）
if (/[?&]debug\b/.test(location.search)) window.__pachi = {
  S, startGame, endGame, countBox, view, perf, startShift, dropHand, setHandN, skipTally, toast, confetti, popAt,
  // 早送り（描画せずに sec 秒ぶん進める）
  ff(sec) { for (let i = 0; i < sec * 60; i++) step(STEP); },
};

toTitle();
requestAnimationFrame(frame);
