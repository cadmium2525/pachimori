// 終わったあとの計数：ドル箱を計数機（ジェットカウンター）のホッパーへ傾けて、玉を流し込む。
// 箱の動きと、ホッパーに落ちた玉を数えて消すところ（描画とは別。node でも試せる）
import { R } from './physics3d.js';
import { BOX, PULL_Z } from './config.js';

// 計数機の置き場所（世界の座標。箱は (0, PULL_Z) に置き、右の縁を軸に右へ傾ける）
export const TALLY_Z = PULL_Z;
// ホッパーの左の縁は箱の右の壁のすぐ下、上の縁は箱の底より少し低い（箱を傾けても当たらない）
const X0 = BOX.w / 2 + BOX.wall - 0.25;
export const COUNTER = {
  x0: X0, w: 7.4, d: 10.8, wall: 0.2, top: -0.75,
  ix0: X0 + 0.2, ix1: X0 + 7.4 - 0.2,   // ホッパーの内のり（x）
  hz: 10.8 / 2 - 0.2,                   // ホッパーの内のり（z、中心から）
  base: -0.75 - 1.7,                    // ホッパーの中の玉の山の高さ（空のとき）
};

// 進み方（秒）
export const TALLY = {
  move: 1.0,      // 箱を計数機の横へ動かす
  tilt: 1.1,      // この時刻から傾け始める
  tiltDur: 2.6,   // 傾けきるまで
  angle: -2.15,   // 傾けきった角度（約 123°。右の壁が下り坂になる）
  holdMax: 3.5,   // 傾けたまま待つ最長
  backDur: 1.3,   // 戻す
};

const ease = (k) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));

/** 傾け始めてから t 秒後の角度。ゆっくり傾け始める（山の上から少しずつ流れる） */
export function tiltAngle(t) {
  const k = Math.min(1, Math.max(0, t / TALLY.tiltDur));
  // 前半はゆっくり、後半で一気に
  const e = k < 0.45 ? 0.32 * ease(k / 0.45) : 0.32 + 0.68 * ease((k - 0.45) / 0.55);
  return TALLY.angle * e;
}

/** 戻し始めてから t 秒後の角度 */
export function backAngle(t, from) {
  return from * (1 - ease(t / TALLY.backDur));
}

/** 傾けきったあとの小刻みなゆすり（残った玉を落とす） */
export function shakeAngle(t) {
  return Math.sin(t * 40) * 0.035 * Math.min(1, t * 2);
}

/** 計数機の床の上にこぼれている玉を片づける（計数機の中に埋まって見えないように） */
export function clearFootprint(w, bz) {
  const { x, z } = w, C = COUNTER;
  for (let i = w.n - 1; i >= 0; i--) {
    if (!w.tag[i]) continue;
    if (x[i] > C.x0 - R && x[i] < C.x0 + C.w + R && Math.abs(z[i] - bz) < C.d / 2 + R) w.remove(i);
  }
}

/**
 * ホッパーに入った玉：縁より下では壁の内側に閉じこめ、山（level）まで落ちたら消して数える。
 * 返り値は数えた玉の数（こぼれ印のない玉だけ）
 */
export function catchBalls(w, bz, level) {
  const { x, y, z, px, pz, tag } = w, C = COUNTER;
  const lx0 = C.ix0 + R, lx1 = C.ix1 - R, lz0 = bz - C.hz + R, lz1 = bz + C.hz - R;
  let c = 0;
  for (let i = w.n - 1; i >= 0; i--) {
    if (y[i] > C.top + R) continue;
    if (x[i] < C.x0 - R || x[i] > C.x0 + C.w + R || z[i] < bz - C.d / 2 - R || z[i] > bz + C.d / 2 + R) continue;
    if (y[i] < level + R) {
      if (!tag[i]) c++;
      w.remove(i);
      continue;
    }
    // 壁の内側へ（はね返さずに止める）
    if (x[i] < lx0) { x[i] = lx0; px[i] = lx0; } else if (x[i] > lx1) { x[i] = lx1; px[i] = lx1; }
    if (z[i] < lz0) { z[i] = lz0; pz[i] = lz0; } else if (z[i] > lz1) { z[i] = lz1; pz[i] = lz1; }
  }
  return c;
}
