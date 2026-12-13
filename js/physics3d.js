// パチ盛り！の 3D 物理エンジン（球どうし・動くドル箱・床。摩擦つきの位置ベース法）
// 長さの単位は「玉の直径 = 1」（パチンコ玉 11mm）。y が上。
// 止まった玉は眠らせて（動かない支えとして扱う）、山がじわじわ崩れるのを防ぐ。

export const R = 0.5;
const D = R * 2;
const D2 = D * D;

// 前方向の隣の升目（同じ組を 2 回解かないように 13 方向）
const NB = [];
for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
  const k = dz * 9 + dy * 3 + dx;
  if (k > 0) NB.push([dx, dy, dz]);
}

export class World {
  constructor(opts = {}) {
    this.max = opts.max || 2000;
    const M = this.max;
    this.x = new Float32Array(M); this.y = new Float32Array(M); this.z = new Float32Array(M);
    this.px = new Float32Array(M); this.py = new Float32Array(M); this.pz = new Float32Array(M);
    this.id = new Uint32Array(M);
    this.touch = new Uint8Array(M);    // 直前のサブステップで触れていた数（箱・床は 3 と数える）
    this.sleep = new Uint8Array(M);
    this.still = new Uint16Array(M);
    this.vprev = new Float32Array(M);
    this.tag = new Uint8Array(M);      // ゲーム側の印（1 = こぼれた）
    this.age = new Float32Array(M);    // こぼれてからの時間など
    this.n = 0;
    this.serial = 0;
    this.frame = 0;

    this.gravity = opts.gravity ?? 260;
    this.substeps = opts.substeps ?? 6;
    this.muS = opts.muS ?? 0.3;
    this.muK = opts.muK ?? 0.18;
    this.damp = opts.damp ?? 0.9995;
    this.restSpeed = opts.restSpeed ?? 1.2;
    this.restDamp = opts.restDamp ?? 0.9;
    this.massScale = opts.massScale ?? 2;
    this.splashK = opts.splashK ?? 0.01;
    this.maxSpeed = opts.maxSpeed ?? 70;
    this.maxSpeedTouch = opts.maxSpeedTouch ?? 18;
    this.sleepSpeed = opts.sleepSpeed ?? 0.9;
    this.sleepFrames = opts.sleepFrames ?? 20;
    this.wakeSpeed = opts.wakeSpeed ?? 5;
    this.wakeAccel = opts.wakeAccel ?? 90;
    this.impactSpeed = opts.impactSpeed ?? 6;       // これより速い横すべりは
    this.impactFriction = opts.impactFriction ?? 0.3; // この割合だけ打ち消す

    // 箱：中心 (bx, bz)、床の上面が y = 0
    this.box = opts.box;
    this.bx = 0; this.bz = 0;
    this.bxT = 0; this.bzT = 0;
    this.bvx = 0; this.bvz = 0;
    this.floorY = opts.floorY ?? -4;   // ホールの床

    // 空間グリッド（升目 = 直径）
    this.g0x = -20; this.g0y = -6; this.g0z = -20;
    this.gw = 40; this.gh = 34; this.gd = 40;
    const NC = this.gw * this.gh * this.gd;
    this.cellStart = new Int32Array(NC + 1);
    this.fill = new Int32Array(NC);
    this.cellOf = new Int32Array(M);
    this.sorted = new Int32Array(M);
    this.woken = new Int32Array(M);
    this.nWoken = 0;

    this.impacts = 0; this.impactX = 0; this.impactPow = 0;
  }

  add(x, y, z, vx = 0, vy = 0, vz = 0) {
    if (this.n >= this.max) return -1;
    const i = this.n++;
    const h = 1 / 60 / this.substeps;
    this.x[i] = x; this.y[i] = y; this.z[i] = z;
    this.px[i] = x - vx * h; this.py[i] = y - vy * h; this.pz[i] = z - vz * h;
    this.id[i] = this.serial++;
    this.touch[i] = 0; this.sleep[i] = 0; this.still[i] = 0;
    this.vprev[i] = Math.hypot(vx, vy, vz); this.tag[i] = 0; this.age[i] = 0;
    return i;
  }

  remove(i) {
    const j = --this.n;
    if (i === j) return;
    this.x[i] = this.x[j]; this.y[i] = this.y[j]; this.z[i] = this.z[j];
    this.px[i] = this.px[j]; this.py[i] = this.py[j]; this.pz[i] = this.pz[j];
    this.id[i] = this.id[j]; this.touch[i] = this.touch[j]; this.sleep[i] = this.sleep[j];
    this.still[i] = this.still[j]; this.vprev[i] = this.vprev[j]; this.tag[i] = this.tag[j]; this.age[i] = this.age[j];
  }

  wakeAll() { this.sleep.fill(0, 0, this.n); this.still.fill(0, 0, this.n); }

  /** 箱の部品（箱の中心から見た直方体 [x0,y0,z0,x1,y1,z1]） */
  boxParts() {
    if (this._parts) return this._parts;
    const b = this.box;
    const hi = b.w / 2, di = b.d / 2, t = b.wall, ho = hi + t, dO = di + t;
    this._parts = [
      [-ho, -t, -dO, ho, 0, dO],          // 底
      [-ho, -t, -dO, -hi, b.h, dO],       // 左
      [hi, -t, -dO, ho, b.h, dO],         // 右
      [-hi, -t, -dO, hi, b.h, -di],       // 奥
      [-hi, -t, di, hi, b.h, dO],         // 手前
    ];
    return this._parts;
  }

  buildGrid() {
    const { n, x, y, z, gw, gh, gd, g0x, g0y, g0z, cellStart, cellOf, sorted, fill } = this;
    cellStart.fill(0);
    const NC = gw * gh * gd;
    for (let i = 0; i < n; i++) {
      let cx = Math.floor(x[i] - g0x), cy = Math.floor(y[i] - g0y), cz = Math.floor(z[i] - g0z);
      if (cx < 0) cx = 0; else if (cx >= gw) cx = gw - 1;
      if (cy < 0) cy = 0; else if (cy >= gh) cy = gh - 1;
      if (cz < 0) cz = 0; else if (cz >= gd) cz = gd - 1;
      const c = (cz * gh + cy) * gw + cx;
      cellOf[i] = c;
      cellStart[c + 1]++;
    }
    for (let c = 0; c < NC; c++) cellStart[c + 1] += cellStart[c];
    fill.set(cellStart.subarray(0, NC));
    for (let i = 0; i < n; i++) sorted[fill[cellOf[i]]++] = i;
  }

  wake(i) {
    if (!this.sleep[i]) return;
    this.sleep[i] = 0; this.still[i] = 0;
    this.px[i] = this.x[i]; this.py[i] = this.y[i]; this.pz[i] = this.z[i];
    this.woken[this.nWoken++] = i;
  }

  // 起きた玉のまわり（上に乗っている玉など）も起こす
  wakeNeighbors() {
    const { x, y, z, gw, gh, gd, cellStart, cellOf, sorted, sleep } = this;
    const r2 = (D * 1.5) ** 2;
    for (let k = 0; k < this.nWoken; k++) {
      const i = this.woken[k];
      const c = cellOf[i], cx = c % gw, cy = ((c / gw) | 0) % gh, cz = (c / (gw * gh)) | 0;
      for (let nz = cz - 1; nz <= cz + 1; nz++) {
        if (nz < 0 || nz >= gd) continue;
        for (let ny = cy - 1; ny <= cy + 2; ny++) {
          if (ny < 0 || ny >= gh) continue;
          for (let nx = cx - 1; nx <= cx + 1; nx++) {
            if (nx < 0 || nx >= gw) continue;
            const nc = (nz * gh + ny) * gw + nx;
            for (let s = cellStart[nc], e = cellStart[nc + 1]; s < e; s++) {
              const j = sorted[s];
              if (!sleep[j]) continue;
              const dx = x[i] - x[j], dy = y[i] - y[j], dz = z[i] - z[j];
              if (dx * dx + dy * dy + dz * dz < r2) {
                sleep[j] = 0; this.still[j] = 0;
                this.px[j] = x[j]; this.py[j] = y[j]; this.pz[j] = z[j];
              }
            }
          }
        }
      }
    }
    this.nWoken = 0;
  }

  solvePairs(h, rev) {
    const { n, x, y, z, px, py, pz, gw, gh, gd, cellStart, cellOf, sorted, muS, muK, touch, sleep } = this;
    const wake2 = (this.wakeSpeed * h) ** 2;
    const deep2 = (D - 0.08) ** 2;
    const ms = this.massScale, sk = this.splashK;
    const impT = this.impactSpeed * h;
    for (let q = 0; q < n; q++) {
      const i = rev ? n - 1 - q : q;
      const c = cellOf[i];
      const cx = c % gw, cy = ((c / gw) | 0) % gh, cz = (c / (gw * gh)) | 0;
      for (let k = -1; k < 13; k++) {
        let nc;
        if (k < 0) nc = c;
        else {
          const o = NB[k];
          const nx = cx + o[0], ny = cy + o[1], nz = cz + o[2];
          if (nx < 0 || nx >= gw || ny < 0 || ny >= gh || nz < 0 || nz >= gd) continue;
          nc = (nz * gh + ny) * gw + nx;
        }
        for (let s = cellStart[nc], e = cellStart[nc + 1]; s < e; s++) {
          const j = sorted[s];
          if (k < 0 && j <= i) continue;
          let si = sleep[i], sj = sleep[j];
          if (si && sj) continue;
          let dx = x[i] - x[j], dy = y[i] - y[j], dz = z[i] - z[j];
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 >= D2 || d2 < 1e-12) continue;
          // 速い玉が当たったり、深くめり込んだりしたら起こす
          const deep = d2 < deep2;
          if (si) {
            const vx = x[j] - px[j], vy = y[j] - py[j], vz = z[j] - pz[j];
            if (deep || vx * vx + vy * vy + vz * vz > wake2) { this.wake(i); si = 0; }
          } else if (sj) {
            const vx = x[i] - px[i], vy = y[i] - py[i], vz = z[i] - pz[i];
            if (deep || vx * vx + vy * vy + vz * vz > wake2) { this.wake(j); sj = 0; }
          }
          let wi, wj;
          if (si) { wi = 0; wj = 1; }
          else if (sj) { wi = 1; wj = 0; }
          else if (touch[i] >= 2 && touch[j] >= 2) {
            // 積み重なっているときは下の玉ほど重く（安定させる）
            const e2 = Math.exp(ms * (y[i] - y[j]));
            wi = e2 / (1 + e2); wj = 1 - wi;
          } else {
            // ぶつかったとき：速い玉ほど自分が止まる（はね散りを抑える）
            const ai = Math.abs(x[i] - px[i]) + Math.abs(y[i] - py[i]) + Math.abs(z[i] - pz[i]) + sk;
            const aj = Math.abs(x[j] - px[j]) + Math.abs(y[j] - py[j]) + Math.abs(z[j] - pz[j]) + sk;
            wi = ai / (ai + aj); wj = 1 - wi;
          }
          const d = Math.sqrt(d2);
          dx /= d; dy /= d; dz /= d;
          const pen = Math.min(D - d, 0.12);
          x[i] += dx * pen * wi; y[i] += dy * pen * wi; z[i] += dz * pen * wi;
          x[j] -= dx * pen * wj; y[j] -= dy * pen * wj; z[j] -= dz * pen * wj;
          touch[i]++; touch[j]++;
          // 摩擦
          const rx = (x[i] - px[i]) - (x[j] - px[j]);
          const ry = (y[i] - py[i]) - (y[j] - py[j]);
          const rz = (z[i] - pz[i]) - (z[j] - pz[j]);
          const rn = rx * dx + ry * dy + rz * dz;
          const tx = rx - rn * dx, ty = ry - rn * dy, tz = rz - rn * dz;
          const tl = Math.sqrt(tx * tx + ty * ty + tz * tz);
          if (tl < 1e-12) continue;
          let f = 1;
          if (tl >= muS * pen) f = Math.min(muK * pen / tl, 1);
          // 勢いよくぶつかったときは横すべりも大きく失う（鉄球が箱の中ですぐおとなしくなる感じ）
          if (tl > impT && f < this.impactFriction) f = this.impactFriction;
          x[i] -= tx * f * wi; y[i] -= ty * f * wi; z[i] -= tz * f * wi;
          x[j] += tx * f * wj; y[j] += ty * f * wj; z[j] += tz * f * wj;
        }
      }
    }
  }

  solveBox(dbx, dbz) {
    const { n, x, y, z, px, py, pz, muS, muK, sleep, touch } = this;
    const parts = this.boxParts();
    const b = this.box, bx = this.bx, bz = this.bz;
    const ho = b.w / 2 + b.wall + R, dO = b.d / 2 + b.wall + R;
    for (let i = 0; i < n; i++) {
      if (sleep[i]) continue;
      const lx = x[i] - bx, lz = z[i] - bz, ly = y[i];
      if (ly > b.h + R || ly < -b.wall - R || lx < -ho || lx > ho || lz < -dO || lz > dO) continue;
      for (let k = 0; k < 5; k++) {
        const p = parts[k];
        const qx0 = x[i] - bx, qy0 = y[i], qz0 = z[i] - bz;
        const qx = qx0 < p[0] ? p[0] : qx0 > p[3] ? p[3] : qx0;
        const qy = qy0 < p[1] ? p[1] : qy0 > p[4] ? p[4] : qy0;
        const qz = qz0 < p[2] ? p[2] : qz0 > p[5] ? p[5] : qz0;
        const dx = qx0 - qx, dy = qy0 - qy, dz = qz0 - qz;
        const d2 = dx * dx + dy * dy + dz * dz;
        let nx = 0, ny = 0, nz = 0, pen;
        if (d2 < 1e-12) {
          // 中心が中に入った：入ってくる前にいた側へ戻す（反対側へ突き抜けないように）
          const ox = px[i] - (bx - dbx), oy = py[i], oz = pz[i] - (bz - dbz);
          if (ox <= p[0]) { nx = -1; pen = qx0 - p[0] + R; }
          else if (ox >= p[3]) { nx = 1; pen = p[3] - qx0 + R; }
          else if (oz <= p[2]) { nz = -1; pen = qz0 - p[2] + R; }
          else if (oz >= p[5]) { nz = 1; pen = p[5] - qz0 + R; }
          else if (oy >= p[4]) { ny = 1; pen = p[4] - qy0 + R; }
          else if (oy <= p[1]) { ny = -1; pen = qy0 - p[1] + R; }
          else {
            const c = [qx0 - p[0], p[3] - qx0, qy0 - p[1], p[4] - qy0, qz0 - p[2], p[5] - qz0];
            let m = 0; for (let a = 1; a < 6; a++) if (c[a] < c[m]) m = a;
            pen = c[m] + R;
            if (m === 0) nx = -1; else if (m === 1) nx = 1; else if (m === 2) ny = -1; else if (m === 3) ny = 1; else if (m === 4) nz = -1; else nz = 1;
          }
        } else {
          if (d2 >= R * R) continue;
          const d = Math.sqrt(d2);
          nx = dx / d; ny = dy / d; nz = dz / d; pen = R - d;
        }
        x[i] += nx * pen; y[i] += ny * pen; z[i] += nz * pen;
        touch[i] += 3;
        // 摩擦（箱の動きに対して）
        const rx = (x[i] - px[i]) - dbx, ry = y[i] - py[i], rz = (z[i] - pz[i]) - dbz;
        const rn = rx * nx + ry * ny + rz * nz;
        const tx = rx - rn * nx, ty = ry - rn * ny, tz = rz - rn * nz;
        const tl = Math.sqrt(tx * tx + ty * ty + tz * tz);
        if (tl < 1e-12) continue;
        let f = 1;
        if (tl >= muS * pen) f = Math.min(muK * pen / tl, 1);
        x[i] -= tx * f; y[i] -= ty * f; z[i] -= tz * f;
      }
    }
  }

  solveFloor() {
    const { n, x, y, z, px, pz, touch } = this;
    const fy = this.floorY + R;
    for (let i = 0; i < n; i++) {
      if (y[i] >= fy) continue;
      y[i] = fy;
      touch[i] += 3;
      // 床の上ではよく止まる
      const tx = x[i] - px[i], tz = z[i] - pz[i];
      x[i] -= tx * 0.25; z[i] -= tz * 0.25;
    }
  }

  /** 1 フレーム（1/60 秒）進める */
  step(dt = 1 / 60) {
    const S = this.substeps;
    const h = dt / S;
    const g = this.gravity * h * h;
    const { x, y, z, px, py, pz, touch, sleep } = this;
    const maxStep = R * 0.4;
    // 箱の動き（このフレームの分）
    const clampS = (v) => Math.max(-maxStep * S, Math.min(maxStep * S, v));
    const wx = clampS(this.bxT - this.bx), wz = clampS(this.bzT - this.bz);
    const bvx = wx / dt, bvz = wz / dt;
    if (Math.hypot(bvx - this.bvx, bvz - this.bvz) / dt > this.wakeAccel) this.wakeAll();
    this.bvx = bvx; this.bvz = bvz;
    const rs2 = (this.restSpeed * h) ** 2, rd = this.restDamp * this.damp, damp = this.damp;
    const vFree2 = (this.maxSpeed * h) ** 2, vTouch2 = (this.maxSpeedTouch * h) ** 2;
    for (let s = 0; s < S; s++) {
      const dbx = wx / S, dbz = wz / S;
      this.bx += dbx; this.bz += dbz;
      const n = this.n;
      for (let i = 0; i < n; i++) {
        if (sleep[i]) {
          // 眠っている玉は箱に乗ったまま動く
          if (!this.tag[i]) { x[i] += dbx; z[i] += dbz; }
          px[i] = x[i]; py[i] = y[i]; pz[i] = z[i];
          continue;
        }
        let vx = x[i] - px[i], vy = y[i] - py[i], vz = z[i] - pz[i];
        const v2 = vx * vx + vy * vy + vz * vz;
        let k = touch[i] >= 3 && v2 < rs2 ? rd : damp;
        const vm2 = touch[i] ? vTouch2 : vFree2;
        if (v2 > vm2) k *= Math.sqrt(vm2 / v2);
        vx *= k; vy *= k; vz *= k;
        px[i] = x[i]; py[i] = y[i]; pz[i] = z[i];
        x[i] += vx; y[i] += vy - g; z[i] += vz;
        touch[i] = 0;
      }
      this.buildGrid();
      this.solvePairs(h, s & 1);
      this.solveBox(dbx, dbz);
      this.solveFloor();
      if (this.nWoken) this.wakeNeighbors();
    }
    // 眠る・着地の判定
    const n = this.n;
    const ss2 = (this.sleepSpeed * h) ** 2;
    let impacts = 0, impX = 0, pow = 0;
    for (let i = 0; i < n; i++) {
      if (sleep[i]) { this.vprev[i] = 0; continue; }
      const vx = x[i] - px[i], vy = y[i] - py[i], vz = z[i] - pz[i];
      const v2 = vx * vx + vy * vy + vz * vz;
      if (v2 < ss2 && touch[i] >= 3) {
        if (++this.still[i] >= this.sleepFrames) sleep[i] = 1;
      } else this.still[i] = 0;
      const v = Math.sqrt(v2) / h;
      if (this.vprev[i] > 25 && v < this.vprev[i] * 0.45) { impacts++; impX += x[i]; pow = Math.max(pow, this.vprev[i]); }
      this.vprev[i] = v;
    }
    this.impacts = impacts;
    this.impactX = impacts ? impX / impacts : 0;
    this.impactPow = pow;
    this.frame++;
    this.checkSupport();
  }

  // 眠っている玉の下の支えがなくなっていたら起こす（宙に浮かないように）
  checkSupport() {
    const { n, x, y, z, gw, gh, gd, cellStart, cellOf, sorted, sleep } = this;
    const b = this.box, bx = this.bx, bz = this.bz;
    const hi = b.w / 2, di = b.d / 2;
    const near2 = (D + 0.06) ** 2;
    this.buildGrid();
    for (let i = 0; i < n; i++) {
      if (!sleep[i]) continue;
      const xi = x[i], yi = y[i], zi = z[i];
      let sup = 0;
      if (yi < R + 0.08 || yi < this.floorY + R + 0.08) sup = 3;
      else {
        const lx = Math.abs(xi - bx), lz = Math.abs(zi - bz);
        if (yi < b.h + R && ((lx > hi - R - 0.08 && lx < hi + b.wall + R) || (lz > di - R - 0.08 && lz < di + b.wall + R))) sup++;
      }
      if (sup < 3) {
        const c = cellOf[i], cx = c % gw, cy = ((c / gw) | 0) % gh, cz = (c / (gw * gh)) | 0;
        outer:
        for (let nz = cz - 1; nz <= cz + 1; nz++) {
          if (nz < 0 || nz >= gd) continue;
          for (let ny = cy - 1; ny <= cy; ny++) {
            if (ny < 0) continue;
            for (let nx = cx - 1; nx <= cx + 1; nx++) {
              if (nx < 0 || nx >= gw) continue;
              const nc = (nz * gh + ny) * gw + nx;
              for (let s = cellStart[nc], e = cellStart[nc + 1]; s < e; s++) {
                const j = sorted[s];
                if (j === i || y[j] > yi - R * 0.2) continue;
                const dx = xi - x[j], dy = yi - y[j], dz = zi - z[j];
                if (dx * dx + dy * dy + dz * dz < near2) { if (++sup >= 3) break outer; }
              }
            }
          }
        }
      }
      if (sup < 3) { sleep[i] = 0; this.still[i] = 0; }
    }
  }

  speed(i, dt = 1 / 60) {
    if (this.sleep[i]) return 0;
    const h = dt / this.substeps;
    const vx = this.x[i] - this.px[i], vy = this.y[i] - this.py[i], vz = this.z[i] - this.pz[i];
    return Math.sqrt(vx * vx + vy * vy + vz * vz) / h;
  }
}
