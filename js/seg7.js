// 7 セグメント LED の数字（計数機の表示）。canvas に描く
const SEG = {
  0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', '-': 'g', ' ': '',
};

/**
 * 右詰めで digits 桁の数字を描く。消えている桁にも薄く「8」を描く（本物の LED のように）
 * g: 2D context, (x, y): 左上, h: 数字の高さ
 */
export function drawSeg(g, value, digits, x, y, h, on = '#ff4a1c', off = 'rgba(255,74,28,0.10)') {
  const s = String(value).slice(-digits).padStart(digits, ' ');
  const w = h * 0.52, t = h * 0.12, pitch = h * 0.7, sk = h * 0.08;
  for (let k = 0; k < digits; k++) {
    const x0 = x + k * pitch;
    const lit = SEG[s[k]] ?? '';
    g.fillStyle = off;
    seg(g, 'abcdefg', x0, y, w, h, t, sk);
    if (lit) {
      g.save();
      g.fillStyle = on;
      g.shadowColor = on;
      g.shadowBlur = h * 0.18;
      seg(g, lit, x0, y, w, h, t, sk);
      g.restore();
    }
  }
}

function seg(g, which, x0, y0, w, h, t, sk) {
  const gap = t * 0.18, m = h / 2;
  // 斜めに倒す（下ほど左）
  const P = (px, py) => [px + (y0 + h - py) / h * sk, py];
  const hs = (xa, xb, yc) => [P(xa + gap, yc), P(xa + t / 2 + gap, yc - t / 2), P(xb - t / 2 - gap, yc - t / 2), P(xb - gap, yc), P(xb - t / 2 - gap, yc + t / 2), P(xa + t / 2 + gap, yc + t / 2)];
  const vs = (xc, ya, yb) => [P(xc, ya + gap), P(xc + t / 2, ya + t / 2 + gap), P(xc + t / 2, yb - t / 2 - gap), P(xc, yb - gap), P(xc - t / 2, yb - t / 2 - gap), P(xc - t / 2, ya + t / 2 + gap)];
  const L = x0 + t / 2, Rr = x0 + w - t / 2, T = y0 + t / 2, B = y0 + h - t / 2;
  const shapes = {
    a: hs(L, Rr, T), g: hs(L, Rr, y0 + m), d: hs(L, Rr, B),
    f: vs(L, T, y0 + m), b: vs(Rr, T, y0 + m), e: vs(L, y0 + m, B), c: vs(Rr, y0 + m, B),
  };
  g.beginPath();
  for (const ch of which) {
    const p = shapes[ch];
    g.moveTo(p[0][0], p[0][1]);
    for (let i = 1; i < p.length; i++) g.lineTo(p[i][0], p[i][1]);
    g.closePath();
  }
  g.fill();
}
