// 後半「手盛り」の決まりごと：手でつかんだ玉をどこに・どの高さで置くか
// （ゲーム本体と、調整用のシミュレーションの両方から使う）
import { R } from './physics3d.js';
import { BOX, FLOOR_Y, HAND_MAX } from './config.js';

// つかんだ玉の並び（真上から見て六角形にすき間なく、真ん中から順に）
export const HAND_OFFSETS = (() => {
  const s = 1.02, a = [];
  for (let j = -4; j <= 4; j++) for (let i = -4; i <= 4; i++) {
    const x = (i + j / 2) * s, z = j * 0.866 * s;
    a.push([x, z, Math.hypot(x, z) + Math.atan2(z, x) * 1e-3]);
  }
  a.sort((p, q) => p[2] - q[2]);
  return a.slice(0, HAND_MAX).map(([x, z]) => [x, z]);
})();

// 手を動かせる範囲（箱の中心から。ふちの上まで手を出せる）
export const HAND_RANGE_X = BOX.w / 2 + 0.3;
export const HAND_RANGE_Z = BOX.d / 2 + 0.3;

// 離すときのすき間（ほとんど置くだけ）
export const HAND_GAP = 0.02;

/** 位置 (px, pz) に玉を真上から下ろしたとき、玉の中心が止まる高さ */
export function supportY(w, px, pz) {
  const b = w.box, hi = b.w / 2, di = b.d / 2, ho = hi + b.wall, dO = di + b.wall;
  const lx = Math.abs(px - w.bx), lz = Math.abs(pz - w.bz);
  let y;
  if (lx > ho || lz > dO) y = FLOOR_Y + R;            // 箱の外
  else if (lx >= hi || lz >= di) y = b.h + R;         // ふちの上
  else {
    y = R;                                            // 箱の底
    const e = Math.min(hi - lx, di - lz);             // ふちの角に引っかかる
    if (e < R) y = Math.max(y, b.h + Math.sqrt(R * R - e * e));
  }
  const { n, x, y: Y, z, tag } = w;
  for (let j = 0; j < n; j++) {
    if (tag[j]) continue;
    const dx = x[j] - px, dz = z[j] - pz, d2 = dx * dx + dz * dz;
    if (d2 < 1) { const t = Y[j] + Math.sqrt(1 - d2); if (t > y) y = t; }
  }
  return y;
}

/** 手のふるえ（つかむ数が多いほど大きい）。t は秒 */
export function handWobble(t, n) {
  const A = 0.02 + 0.03 * (n - 1);
  return [
    A * (0.6 * Math.sin(t * 1.9) + 0.4 * Math.sin(t * 4.7 + 1.3)),
    A * (0.6 * Math.sin(t * 1.4 + 2.0) + 0.4 * Math.sin(t * 5.3)),
  ];
}

/** 玉をつかみ直す時間（秒） */
export function refillTime(n) { return 0.3 + 0.025 * n; }

/**
 * 手の中心 (hx, hz)（世界の座標）で n 玉を離すときの位置。
 * 手は一番高いところに触れるまで下ろすので、低いところの玉はそこから落ちる。
 */
export function planDrop(w, hx, hz, n, out = []) {
  out.length = 0;
  let top = -1e9;
  for (let k = 0; k < n; k++) {
    const px = hx + HAND_OFFSETS[k][0], pz = hz + HAND_OFFSETS[k][1];
    const y = supportY(w, px, pz);
    if (y > top) top = y;
    out.push([px, pz, y]);
  }
  return { pts: out, top: top + HAND_GAP };
}

/** 実際に置く */
export function dropBalls(w, plan) {
  let c = 0;
  for (const p of plan.pts) if (w.add(p[0], plan.top, p[1], 0, -0.3, 0) >= 0) c++;
  return c;
}
