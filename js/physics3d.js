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
    // 眠る判定の基準位置（小刻みに震えていても、ここから離れなければ止まっているとみなす）
    this.ax = new Float32Array(M); this.ay = new Float32Array(M); this.az = new Float32Array(M);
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
    this.sleepDist = opts.sleepDist ?? 0.05;
    this.sleepFrames = opts.sleepFrames ?? 24;
    this.wakeSpeed = opts.wakeSpeed ?? 8;    // 起きている玉の小さなふるえでは起こさない
    this.wakeAccel = opts.wakeAccel ?? 90;
    this.impactSpeed = opts.impactSpeed ?? 6;       // これより速い横すべりは
    this.impactFriction = opts.impactFriction ?? 0.3; // この割合だけ打ち消す
    this.stabMargin = opts.stabMargin ?? 0.9;  // 大きいほど山の斜面がゆるくなる
    this.altOrder = opts.altOrder ?? 2;      // 解く順番：0 固定、1 サブステップごと、2 フレームごとに逆順（左右のかたよりを消す）

    // 箱：中心 (bx, bz)、床の上面が y = 0
    this.box = opts.box;
    this.bx = 0; this.bz = 0;
    this.bxT = 0; this.bzT = 0;
    this.bvx = 0; this.bvz = 0;
    // 箱の傾き（z 軸まわり、ラジアン。負で右へ傾く）。回す軸は右の壁の上の外側の角（計数機へ流し込むとき）
    this.rz = 0; this.rzT = 0;
    this.noSleep = false;              // true の間は玉を眠らせない（箱を傾けているとき）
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

  /**
   * 箱の部品（箱の中心から見た直方体 [x0,y0,z0,x1,y1,z1]）。
   * tallWalls > 0 の間は、右以外の壁の外側のふちに見えない薄い板を立てて、その分だけ高くする
   * （傾けて流し込むとき、山の手前・奥・左の斜面の玉が横からこぼれず、右の縁からまとまって流れ出るように）
   */
  boxParts() {
    const tall = this.tallWalls || 0;
    if (this._parts && this._partsTall === tall) return this._parts;
    const b = this.box;
    const hi = b.w / 2, di = b.d / 2, t = b.wall, ho = hi + t, dO = di + t;
    this._partsTall = tall;
    this._parts = [
      [-ho, -t, -dO, ho, 0, dO],          // 底
      [-ho, -t, -dO, -hi, b.h, dO],       // 左
      [hi, -t, -dO, ho, b.h, dO],         // 右
      [-hi, -t, -dO, hi, b.h, -di],       // 奥
      [-hi, -t, di, hi, b.h, dO],         // 手前
    ];
    if (tall > 0) {
      const y0 = b.h - 0.3, y1 = b.h + tall, e = 0.06;
      this._parts.push(
        [-ho, y0, -dO, -ho + e, y1, dO],  // 左のふちの上
        [-ho, y0, -dO, ho, y1, -dO + e],  // 奥のふちの上
        [-ho, y0, dO - e, ho, y1, dO],    // 手前のふちの上
      );
    }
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
          if (si || sj) {
            // 相手との速さの差で判断（眠っている玉も箱といっしょに動いている）
            const vx = (x[j] - px[j]) - (x[i] - px[i]), vy = (y[j] - py[j]) - (y[i] - py[i]), vz = (z[j] - pz[j]) - (z[i] - pz[i]);
            if (deep || vx * vx + vy * vy + vz * vz > wake2) { if (si) { this.wake(i); si = 0; } else { this.wake(j); sj = 0; } }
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

  // 箱との当たり。箱の動き（このサブステップで dbx, dbz だけ動き、角度が (c0,s0) → (c1,s1) になった）も
  // 摩擦に入れる。玉の位置を箱から見た座標（傾きを戻した座標）に直して、直方体の部品と比べる。
  solveBox(dbx, dbz, c0 = 1, s0 = 0, c1 = 1, s1 = 0) {
    const { n, x, y, z, px, py, pz, muS, muK, sleep, touch } = this;
    const parts = this.boxParts();
    const b = this.box, bx = this.bx, bz = this.bz;
    const ho = b.w / 2 + b.wall + R, dO = b.d / 2 + b.wall + R, top = b.h + (this.tallWalls || 0) + R, np = parts.length;
    const pvx = b.w / 2 + b.wall, pvy = b.h;          // 回す軸（箱の中心から見た位置）
    const PX = bx + pvx, PY = pvy, PX0 = PX - dbx, bz0 = bz - dbz;
    const dc = c1 - c0, ds = s1 - s0;
    for (let i = 0; i < n; i++) {
      if (sleep[i]) continue;
      {
        const rx = x[i] - PX, ry = y[i] - PY;
        const lx = pvx + c1 * rx + s1 * ry, ly = pvy - s1 * rx + c1 * ry, lz = z[i] - bz;
        if (ly > top || ly < -b.wall - R || lx < -ho || lx > ho || lz < -dO || lz > dO) continue;
      }
      for (let k = 0; k < np; k++) {
        const p = parts[k];
        const rx = x[i] - PX, ry = y[i] - PY;
        const qx0 = pvx + c1 * rx + s1 * ry, qy0 = pvy - s1 * rx + c1 * ry, qz0 = z[i] - bz;
        const qx = qx0 < p[0] ? p[0] : qx0 > p[3] ? p[3] : qx0;
        const qy = qy0 < p[1] ? p[1] : qy0 > p[4] ? p[4] : qy0;
        const qz = qz0 < p[2] ? p[2] : qz0 > p[5] ? p[5] : qz0;
        const dx = qx0 - qx, dy = qy0 - qy, dz = qz0 - qz;
        const d2 = dx * dx + dy * dy + dz * dz;
        let nx = 0, ny = 0, nz = 0, pen;
        if (d2 < 1e-12) {
          // 中心が中に入った：入ってくる前にいた側へ戻す（反対側へ突き抜けないように）
          const rx0 = px[i] - PX0, ry0 = py[i] - PY;
          const ox = pvx + c0 * rx0 + s0 * ry0, oy = pvy - s0 * rx0 + c0 * ry0, oz = pz[i] - bz0;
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
        // 箱の向きから世界の向きへ
        const wx = c1 * nx - s1 * ny, wy = s1 * nx + c1 * ny, wz = nz;
        x[i] += wx * pen; y[i] += wy * pen; z[i] += wz * pen;
        touch[i] += 3;
        // 摩擦（その場所の箱の面の動きに対して）
        const ex = qx0 + nx * pen - pvx, ey = qy0 + ny * pen - pvy;
        const mx = dbx + dc * ex - ds * ey, my = ds * ex + dc * ey;
        const rx2 = (x[i] - px[i]) - mx, ry2 = (y[i] - py[i]) - my, rz2 = (z[i] - pz[i]) - dbz;
        const rn = rx2 * wx + ry2 * wy + rz2 * wz;
        const tx = rx2 - rn * wx, ty = ry2 - rn * wy, tz = rz2 - rn * wz;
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
    // 傾き：箱のいちばん遠いところ（軸から約 17）が 1 サブステップで maxStep より動かないように
    const b = this.box;
    const rotMax = maxStep / (b.w + 2 * b.wall + b.h + 1);
    let wr = this.rzT - this.rz;
    if (wr > rotMax * S) wr = rotMax * S; else if (wr < -rotMax * S) wr = -rotMax * S;
    if (wr !== 0) this.wakeAll();
    const pvx = b.w / 2 + b.wall, pvy = b.h;
    this.bvx = bvx; this.bvz = bvz;
    const rs2 = (this.restSpeed * h) ** 2, rd = this.restDamp * this.damp, damp = this.damp;
    const vFree2 = (this.maxSpeed * h) ** 2, vTouch2 = (this.maxSpeedTouch * h) ** 2;
    for (let s = 0; s < S; s++) {
      const dbx = wx / S, dbz = wz / S;
      this.bx += dbx; this.bz += dbz;
      const a0 = this.rz;
      this.rz += wr / S;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(this.rz), s1 = Math.sin(this.rz);
      const n = this.n;
      for (let i = 0; i < n; i++) {
        if (sleep[i]) {
          // 眠っている玉は箱に乗ったまま動く（速さも箱と同じ。上の玉が置いていかれないように）
          px[i] = x[i]; py[i] = y[i]; pz[i] = z[i];
          if (!this.tag[i]) {
            if (wr !== 0) {
              // 傾いていく箱：箱から見た位置のまま回す
              const rx = x[i] - (this.bx - dbx + pvx), ry = y[i] - pvy;
              const ex = c0 * rx + s0 * ry, ey = -s0 * rx + c0 * ry;
              x[i] = this.bx + pvx + c1 * ex - s1 * ey; y[i] = pvy + s1 * ex + c1 * ey; z[i] += dbz;
            } else { x[i] += dbx; z[i] += dbz; }
          }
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
      this.solvePairs(h, this.altOrder === 0 ? 0 : this.altOrder === 2 ? (this.frame & 1) : (s & 1));
      this.solveBox(dbx, dbz, c0, s0, c1, s1);
      this.solveFloor();
      if (this.nWoken) this.wakeNeighbors();
    }
    // 眠る・着地の判定
    const n = this.n;
    const sd2 = this.sleepDist * this.sleepDist;
    const { ax, ay, az, still } = this;
    let impacts = 0, impX = 0, pow = 0;
    for (let i = 0; i < n; i++) {
      if (sleep[i]) { this.vprev[i] = 0; continue; }
      const vx = x[i] - px[i], vy = y[i] - py[i], vz = z[i] - pz[i];
      const v2 = vx * vx + vy * vy + vz * vz;
      if (touch[i] >= 3) {
        if (still[i] === 0) { ax[i] = x[i]; ay[i] = y[i]; az[i] = z[i]; still[i] = 1; }
        else {
          const ex = x[i] - ax[i], ey = y[i] - ay[i], ez = z[i] - az[i];
          if (ex * ex + ey * ey + ez * ez < sd2) { if (++still[i] >= this.sleepFrames && !this.noSleep) sleep[i] = 1; }
          else still[i] = 0;
        }
      } else still[i] = 0;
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

  // 眠っている玉が「支えの上に乗っているか」を調べ、乗っていなければ起こす。
  // 下で触れている玉（と箱の壁）の向きを真上から見て、玉の中心がそれらに囲まれていれば安定。
  // 向きのすき間が半周（π − stabMargin）以上あると、そちらへ転がり落ちるはずなので眠らせない。
  checkSupport() {
    if (this.noSleep || this.rz !== 0) return;
    const { n, x, y, z, gw, gh, gd, cellStart, cellOf, sorted, sleep } = this;
    const b = this.box, bx = this.bx, bz = this.bz;
    const hi = b.w / 2, di = b.d / 2, ho = hi + b.wall, dO = di + b.wall;
    const near2 = (D + 0.06) ** 2;
    const lim = Math.PI - this.stabMargin;
    const ang = this._ang || (this._ang = new Float64Array(64));
    this.buildGrid();
    for (let i = 0; i < n; i++) {
      if (!sleep[i]) continue;
      const xi = x[i], yi = y[i], zi = z[i];
      if (yi < R + 0.08 || yi < this.floorY + R + 0.08) continue;          // 箱の底・ホールの床
      const sx = xi - bx, sz = zi - bz, lx = Math.abs(sx), lz = Math.abs(sz);
      let k = 0, center = false;
      // 箱のふち（壁の上面）
      if (lx <= ho && lz <= dO && (lx >= hi || lz >= di)) {
        if (yi < b.h + R + 0.08 && yi > b.h) continue;                      // 壁の上に乗っている
      }
      if (lx < ho && lz < dO) {
        // 壁の内側の面（ふちより下）や、ふちの角
        if (lx > hi - R - 0.06 && lx < hi && lz < di + 0.01 && yi < b.h + R + 0.06) ang[k++] = sx > 0 ? 0 : Math.PI;
        if (lz > di - R - 0.06 && lz < di && lx < hi + 0.01 && yi < b.h + R + 0.06) ang[k++] = sz > 0 ? Math.PI / 2 : -Math.PI / 2;
      }
      const c = cellOf[i], cx = c % gw, cy = ((c / gw) | 0) % gh, cz = (c / (gw * gh)) | 0;
      for (let nz = cz - 1; nz <= cz + 1 && !center; nz++) {
        if (nz < 0 || nz >= gd) continue;
        for (let ny = cy - 1; ny <= cy && !center; ny++) {
          if (ny < 0) continue;
          for (let nx = cx - 1; nx <= cx + 1; nx++) {
            if (nx < 0 || nx >= gw) continue;
            const nc = (nz * gh + ny) * gw + nx;
            for (let s = cellStart[nc], e = cellStart[nc + 1]; s < e; s++) {
              const j = sorted[s];
              if (j === i || y[j] > yi - 0.05) continue;
              const dx = x[j] - xi, dy = y[j] - yi, dz = z[j] - zi;
              if (dx * dx + dy * dy + dz * dz >= near2) continue;
              if (dx * dx + dz * dz < 0.01) { center = true; break; }       // ほぼ真下
              if (k < 64) ang[k++] = Math.atan2(dz, dx);
            }
            if (center) break;
          }
        }
      }
      if (center) continue;
      let ok = false;
      if (k >= 2) {
        const a = ang.subarray(0, k).sort();
        let gap = a[0] + Math.PI * 2 - a[k - 1];
        for (let m = 1; m < k && gap < lim; m++) { const g = a[m] - a[m - 1]; if (g > gap) gap = g; }
        ok = gap < lim;
      }
      if (!ok) { sleep[i] = 0; this.still[i] = 0; }
    }
  }

  speed(i, dt = 1 / 60) {
    if (this.sleep[i]) return 0;
    const h = dt / this.substeps;
    const vx = this.x[i] - this.px[i], vy = this.y[i] - this.py[i], vz = this.z[i] - this.pz[i];
    return Math.sqrt(vx * vx + vy * vy + vz * vz) / h;
  }
}
