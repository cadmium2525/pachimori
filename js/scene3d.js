// 3D の描画（three.js）。パチンコ台・下皿・ドル箱・玉・ホール。
import {
  WebGLRenderer, Scene, PerspectiveCamera, Color, Fog, HemisphereLight, DirectionalLight, PointLight, AmbientLight,
  PMREMGenerator, RoomEnvironment, Mesh, Group, BoxGeometry, PlaneGeometry, SphereGeometry, CylinderGeometry, RingGeometry, CapsuleGeometry,
  MeshStandardMaterial, MeshBasicMaterial, InstancedMesh, CanvasTexture, SRGBColorSpace, RepeatWrapping,
  ACESFilmicToneMapping, PCFShadowMap, DynamicDrawUsage, Vector3, Matrix4, AdditiveBlending, DoubleSide,
} from 'three';
import { R } from './physics3d.js';
import { BOX, FLOOR_Y, SPOUT, HAND_MAX } from './config.js';

const FONT = '"Hiragino Maru Gothic ProN", "Hiragino Sans", "Yu Gothic", "Meiryo", "Noto Sans JP", sans-serif';

export class Scene3D {
  constructor(canvas, maxBalls) {
    this.canvas = canvas;
    this.mobile = matchMedia('(pointer: coarse)').matches;
    const r = this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.outputColorSpace = SRGBColorSpace;
    r.toneMapping = ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true;
    r.shadowMap.type = PCFShadowMap;
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    r.setPixelRatio(this.pixelRatio);

    const s = this.scene = new Scene();
    s.background = new Color(0x1a0b2e);
    s.fog = new Fog(0x1a0b2e, 55, 120);
    const pm = new PMREMGenerator(r);
    s.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    s.environmentIntensity = 0.8;

    this.camera = new PerspectiveCamera(50, 9 / 16, 0.5, 200);
    this.camLook = new Vector3();

    // 光
    s.add(new HemisphereLight(0xffe9d0, 0x3a1450, 0.6));
    s.add(new AmbientLight(0xffffff, 0.15));
    const sun = this.sun = new DirectionalLight(0xfff2e0, 2.2);
    sun.position.set(6, 30, 14);
    sun.target.position.set(0, 0, 0);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    const sc = sun.shadow.camera;
    sc.left = -14; sc.right = 14; sc.top = 14; sc.bottom = -14; sc.near = 5; sc.far = 60;
    sun.shadow.bias = -0.0008;
    sun.shadow.normalBias = 0.02;
    s.add(sun, sun.target);
    const pink = new PointLight(0xff3d8b, 30, 30, 1.6);
    pink.position.set(-9, 14, -4);
    const cyan = new PointLight(0x3dd8ff, 22, 30, 1.6);
    cyan.position.set(9, 12, -3);
    s.add(pink, cyan);

    this.buildHall();
    this.buildMachine();
    this.buildBox();
    this.buildBalls(maxBalls);
    this.buildMarker();
    this.buildHand();
    this.t = 0;
    this.faceT = 0;
  }

  resize(w, h) {
    this.renderer.setSize(w, h, false);
    const cam = this.camera;
    cam.aspect = w / h;
    cam.fov = cam.aspect < 0.75 ? 50 : 42;
    cam.updateProjectionMatrix();
    // 箱（と少しの余白）が横に収まり、台の下皿まで縦に収まる距離
    const v = (cam.fov / 2) * Math.PI / 180;
    const hh = Math.atan(Math.tan(v) * cam.aspect);
    this.camDist = Math.max(9.2 / Math.tan(hh), (cam.aspect < 0.75 ? 11.5 : 15) / Math.tan(v));
    // 後半（手盛り）：箱に寄って、上から見下ろす
    this.handDist = Math.max(7.6 / Math.tan(hh), 6.6 / Math.tan(v));
    this.portrait = cam.aspect < 0.75;
  }

  setLowQuality(low) {
    this.renderer.setPixelRatio(low ? Math.min(this.pixelRatio, 1.25) : this.pixelRatio);
    this.renderer.shadowMap.enabled = !low;
    this.sun.castShadow = !low;
    this.scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
    this.renderer.setSize(this.canvas.clientWidth, this.canvas.clientHeight, false);
  }

  // ---------- ホール（床・まわりの台） ----------
  buildHall() {
    const s = this.scene;
    // じゅうたん
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#5b0f24'; g.fillRect(0, 0, 256, 256);
    g.fillStyle = '#7a1630';
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
      const x = i * 32 + (j % 2) * 16, y = j * 32;
      g.beginPath(); g.moveTo(x + 16, y + 4); g.lineTo(x + 28, y + 16); g.lineTo(x + 16, y + 28); g.lineTo(x + 4, y + 16); g.closePath(); g.fill();
    }
    g.fillStyle = 'rgba(255,200,80,0.35)';
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { g.beginPath(); g.arc(i * 32 + (j % 2) * 16 + 16, j * 32 + 16, 2, 0, 7); g.fill(); }
    const tex = new CanvasTexture(c);
    tex.colorSpace = SRGBColorSpace;
    tex.wrapS = tex.wrapT = RepeatWrapping;
    tex.repeat.set(10, 10);
    const floor = new Mesh(new PlaneGeometry(120, 120), new MeshStandardMaterial({ map: tex, roughness: 0.95 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = FLOOR_Y;
    floor.receiveShadow = true;
    s.add(floor);

    // 両どなり・奥の台（光る面だけ）
    const faceTex = this.makeNeighborFace();
    const body = new MeshStandardMaterial({ color: 0x2a1530, roughness: 0.6, metalness: 0.2 });
    const face = new MeshBasicMaterial({ map: faceTex, color: 0x777777 });
    for (const x of [-15, 15, -29, 29]) {
      const m = new Mesh(new BoxGeometry(13, 24, 3), body);
      m.position.set(x, 18, -10);
      s.add(m);
      const f = new Mesh(new PlaneGeometry(11, 15), face);
      f.position.set(x, 20, -8.45);
      s.add(f);
    }
    // 島の台座（台の下の棚）
    const shelf = new Mesh(new BoxGeometry(80, 12.2, 4), new MeshStandardMaterial({ color: 0x2b0d1f, roughness: 0.8 }));
    shelf.position.set(0, FLOOR_Y + 6.1, -10.5);
    shelf.receiveShadow = true;
    s.add(shelf);
    // 天井のライン照明（光る帯）
    const strip = new Mesh(new BoxGeometry(80, 0.3, 0.6), new MeshBasicMaterial({ color: 0xffe0a0 }));
    strip.position.set(0, 34, -6);
    s.add(strip);
  }

  makeNeighborFace() {
    const c = document.createElement('canvas');
    c.width = 128; c.height = 176;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(64, 80, 5, 64, 88, 90);
    gr.addColorStop(0, '#3a7bd5'); gr.addColorStop(1, '#0a1a33');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 176);
    g.fillStyle = '#f5d76e'; g.fillRect(34, 50, 60, 44);
    g.fillStyle = '#111'; g.fillRect(38, 54, 52, 36);
    g.fillStyle = '#ff5a3d'; g.font = `900 22px ${FONT}`; g.textAlign = 'center'; g.fillText('777', 64, 80);
    const t = new CanvasTexture(c);
    t.colorSpace = SRGBColorSpace;
    return t;
  }

  // ---------- パチンコ台と下皿 ----------
  buildMachine() {
    const s = this.scene;
    const m = this.machine = new Group();
    m.position.set(0, 0, -10);
    s.add(m);
    const red = new MeshStandardMaterial({ color: 0xc8102e, roughness: 0.35, metalness: 0.1 });
    const chrome = new MeshStandardMaterial({ color: 0xdfe3ea, roughness: 0.15, metalness: 1 });
    // 本体
    const cab = new Mesh(new BoxGeometry(13, 23, 3), red);
    cab.position.set(0, 20, 0);
    cab.castShadow = true;
    m.add(cab);
    // 盤面（動く絵）
    this.faceCanvas = document.createElement('canvas');
    this.faceCanvas.width = 384; this.faceCanvas.height = 448;
    this.faceTex = new CanvasTexture(this.faceCanvas);
    this.faceTex.colorSpace = SRGBColorSpace;
    const face = new Mesh(new PlaneGeometry(11.4, 13.3), new MeshBasicMaterial({ map: this.faceTex }));
    face.position.set(0, 22, 1.52);
    m.add(face);
    // ガラスの縁
    const rim = new Mesh(new BoxGeometry(12.2, 14.1, 0.2), chrome);
    rim.position.set(0, 22, 1.42);
    m.add(rim);
    // 上皿
    const upper = new Mesh(new BoxGeometry(11, 1.2, 2.4), red);
    upper.position.set(0, 13.6, 2.4);
    m.add(upper);
    // 下皿（玉の出口まで伸びる樋）
    const z0 = 1.5, z1 = 10 + SPOUT.z + 0.8, len = z1 - z0;
    const trayBase = new Mesh(new BoxGeometry(4.6, 0.35, len), chrome);
    trayBase.position.set(0, SPOUT.y + 0.85, (z0 + z1) / 2);
    trayBase.receiveShadow = true; trayBase.castShadow = true;
    m.add(trayBase);
    for (const sx of [-2.4, 2.4]) {
      const side = new Mesh(new BoxGeometry(0.25, 1.1, len), chrome);
      side.position.set(sx, SPOUT.y + 1.3, trayBase.position.z);
      side.castShadow = true;
      m.add(side);
    }
    const front = new Mesh(new BoxGeometry(4.85, 1.1, 0.25), chrome);
    front.position.set(0, SPOUT.y + 1.3, z1 + 0.1);
    m.add(front);
    // 下皿の中の玉（飾り）
    const deco = new InstancedMesh(new SphereGeometry(R, 14, 10), new MeshStandardMaterial({ color: 0xd8dce4, metalness: 1, roughness: 0.2 }), 60);
    const mtx = new Matrix4();
    let k = 0;
    for (let zi = 0; zi < 12 && k < 60; zi++) for (let xi = 0; xi < 5 && k < 60; xi++) {
      if (zi > 8 && xi % 2) continue;
      mtx.makeTranslation(-1.9 + xi * 0.95 + (zi % 2) * 0.3, SPOUT.y + 1.55, 2.2 + zi * 0.86);
      deco.setMatrixAt(k++, mtx);
    }
    deco.count = k;
    deco.castShadow = true;
    m.add(deco);
    // 玉の出口（黒い穴）
    const hole = new Mesh(new CylinderGeometry(0.75, 0.75, 0.4, 20), new MeshBasicMaterial({ color: 0x111111 }));
    hole.position.set(SPOUT.x, SPOUT.y + 0.85, 10 + SPOUT.z);
    m.add(hole);
    // レバー
    this.lever = new Group();
    const arm = new Mesh(new BoxGeometry(0.35, 0.35, 2.2), new MeshStandardMaterial({ color: 0x222228, roughness: 0.5 }));
    arm.position.z = 1.1;
    const knob = new Mesh(new SphereGeometry(0.45, 16, 12), new MeshStandardMaterial({ color: 0xff4d6d, roughness: 0.3 }));
    knob.position.z = 2.2;
    this.leverKnob = knob;
    this.lever.add(arm, knob);
    this.lever.position.set(2.9, SPOUT.y + 1.0, 10 + SPOUT.z - 1.2);
    m.add(this.lever);
    // 台のランプ
    this.lamps = [];
    const lampGeo = new SphereGeometry(0.32, 12, 8);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const mat = new MeshBasicMaterial({ color: 0xff0000 });
      const l = new Mesh(lampGeo, mat);
      l.position.set(Math.cos(a) * 6.2, 22 + Math.sin(a) * 7.2, 1.6);
      m.add(l);
      this.lamps.push(l);
    }
  }

  drawFace(phase) {
    const g = this.faceCanvas.getContext('2d');
    const W = 384, H = 448, t = this.t;
    const fever = phase === 'play' || phase === 'countdown';
    let gr = g.createRadialGradient(W / 2, H / 2, 10, W / 2, H / 2, 260);
    gr.addColorStop(0, '#2b6cb0'); gr.addColorStop(0.7, '#123a6b'); gr.addColorStop(1, '#081a33');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    // 釘
    if (!this.nails) {
      this.nails = [];
      for (let row = 0; row < 26; row++) for (let col = 0; col < 24; col++) {
        const x = 16 + col * 15 + (row % 2) * 7.5, y = 18 + row * 16;
        const ex = (x - W / 2) / 180, ey = (y - H / 2) / 210;
        if (ex * ex + ey * ey > 1) continue;
        if (x > 90 && x < 294 && y > 120 && y < 300) continue;
        if ((row * 7 + col * 3) % 5 === 0) continue;
        this.nails.push([x, y]);
      }
    }
    g.fillStyle = '#efe8cc';
    for (const [x, y] of this.nails) { g.beginPath(); g.arc(x, y, 1.6, 0, 7); g.fill(); }
    // 液晶
    gr = g.createLinearGradient(0, 120, 0, 300);
    gr.addColorStop(0, '#f5d76e'); gr.addColorStop(1, '#a8741a');
    g.fillStyle = gr; rr(g, 92, 118, 200, 184, 14); g.fill();
    const lx = 102, ly = 128, lw = 180, lh = 164;
    const lg = g.createLinearGradient(0, ly, 0, ly + lh);
    if (fever) { const hh = (t * 120) % 360; lg.addColorStop(0, `hsl(${hh},80%,24%)`); lg.addColorStop(1, `hsl(${(hh + 60) % 360},80%,12%)`); }
    else { lg.addColorStop(0, '#10243f'); lg.addColorStop(1, '#050b16'); }
    g.fillStyle = lg; rr(g, lx, ly, lw, lh, 8); g.fill();
    g.save(); rr(g, lx, ly, lw, lh, 8); g.clip();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    if (fever) {
      g.font = `900 64px ${FONT}`;
      for (let k = 0; k < 3; k++) {
        const x = lx + 32 + k * 58, y = ly + 70 + Math.sin(t * 8 + k) * 3;
        const gg = g.createLinearGradient(0, y - 30, 0, y + 30);
        gg.addColorStop(0, '#fff6b0'); gg.addColorStop(0.5, '#ffb000'); gg.addColorStop(1, '#ff3d00');
        g.fillStyle = gg; g.fillText('7', x, y);
      }
      g.font = `900 24px ${FONT}`;
      g.fillStyle = Math.floor(t * 4) % 2 ? '#fff' : '#ffe14d';
      g.fillText('大当たり！', lx + lw / 2, ly + lh - 32);
    } else {
      const sym = ['7', '★', 'BAR', '♦', '7', '♣'];
      for (let k = 0; k < 3; k++) {
        const pos = t * (1.2 + k * 0.35);
        for (let m = -1; m <= 1; m++) {
          const idx = ((Math.floor(pos) + m) % sym.length + sym.length) % sym.length;
          const y = ly + 80 + (m - (pos % 1)) * 62;
          g.fillStyle = sym[idx] === '7' ? '#ff5a3d' : '#d9e6ff';
          g.font = `900 ${sym[idx] === 'BAR' ? 28 : 54}px ${FONT}`;
          g.fillText(sym[idx], lx + 32 + k * 58, y);
        }
      }
      g.fillStyle = 'rgba(0,0,0,0.4)'; g.fillRect(lx, ly, lw, 26); g.fillRect(lx, ly + lh - 26, lw, 26);
    }
    g.restore();
    // 映り込み
    gr = g.createLinearGradient(0, 0, W, H);
    gr.addColorStop(0, 'rgba(255,255,255,0.16)'); gr.addColorStop(0.3, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    this.faceTex.needsUpdate = true;
  }

  // ---------- ドル箱 ----------
  buildBox() {
    const b = BOX, t = b.wall;
    const box = this.box = new Group();
    this.scene.add(box);
    const mat = new MeshStandardMaterial({ color: 0xd0122f, roughness: 0.42, metalness: 0.0 });
    const add = (w, h, d, x, y, z, m = mat) => {
      const me = new Mesh(new BoxGeometry(w, h, d), m);
      me.position.set(x, y, z);
      me.castShadow = true; me.receiveShadow = true;
      box.add(me);
      return me;
    };
    const ho = b.w / 2 + t, dO = b.d / 2 + t;
    add(ho * 2, t, dO * 2, 0, -t / 2, 0);                       // 底
    add(t, b.h + t, dO * 2, -b.w / 2 - t / 2, (b.h - t) / 2, 0);  // 左
    add(t, b.h + t, dO * 2, b.w / 2 + t / 2, (b.h - t) / 2, 0);   // 右
    add(b.w, b.h + t, t, 0, (b.h - t) / 2, -b.d / 2 - t / 2);     // 奥
    add(b.w, b.h + t, t, 0, (b.h - t) / 2, b.d / 2 + t / 2);      // 手前
    // 縁（少し外に張り出したふち）
    const lip = new MeshStandardMaterial({ color: 0xe8203f, roughness: 0.35 });
    add(ho * 2 + 0.5, 0.25, 0.55, 0, b.h + 0.02, dO + 0.0, lip);
    add(ho * 2 + 0.5, 0.25, 0.55, 0, b.h + 0.02, -dO + 0.0, lip);
    add(0.55, 0.25, dO * 2 + 0.5, ho, b.h + 0.02, 0, lip);
    add(0.55, 0.25, dO * 2 + 0.5, -ho, b.h + 0.02, 0, lip);
    // 前の文字
    const c = document.createElement('canvas');
    c.width = 512; c.height = 128;
    const g = c.getContext('2d');
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = 'rgba(255,240,210,0.85)';
    g.font = `900 64px ${FONT}`;
    g.fillText('PACHI MORI', 256, 54);
    g.font = `700 22px ${FONT}`;
    g.fillText('ホールの持ち出しを禁じます', 256, 106);
    const lt = new CanvasTexture(c);
    lt.colorSpace = SRGBColorSpace;
    const label = new Mesh(new PlaneGeometry(7, 1.75), new MeshBasicMaterial({ map: lt, transparent: true, color: 0xdddddd }));
    label.position.set(0, b.h * 0.45, dO + 0.01);
    box.add(label);
    // 台車
    const dark = new MeshStandardMaterial({ color: 0x30343d, roughness: 0.6, metalness: 0.4 });
    add(ho * 2 - 0.6, 0.4, dO * 2 - 0.6, 0, -t - 0.2, 0, dark);
    const legH = -FLOOR_Y - t - 0.4 - 0.5;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const leg = new Mesh(new CylinderGeometry(0.18, 0.18, legH, 8), dark);
      leg.position.set(sx * (ho - 1), -t - 0.4 - legH / 2, sz * (dO - 1));
      leg.castShadow = true;
      box.add(leg);
      const wheel = new Mesh(new CylinderGeometry(0.45, 0.45, 0.3, 14), new MeshStandardMaterial({ color: 0x111111, roughness: 0.8 }));
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(sx * (ho - 1), FLOOR_Y + 0.45, sz * (dO - 1));
      box.add(wheel);
    }
  }

  // ---------- 玉 ----------
  buildBalls(max) {
    const seg = this.mobile ? [14, 10] : [20, 14];
    const mat = new MeshStandardMaterial({ color: 0xdfe3ea, metalness: 1, roughness: 0.16, envMapIntensity: 1.3 });
    const m = this.balls = new InstancedMesh(new SphereGeometry(R, seg[0], seg[1]), mat, max);
    m.instanceMatrix.setUsage(DynamicDrawUsage);
    m.castShadow = true;
    m.receiveShadow = true;
    m.frustumCulled = false;
    m.count = 0;
    this.scene.add(m);
  }

  // 玉が落ちるところの目印
  buildMarker() {
    const mk = this.marker = new Mesh(new RingGeometry(0.55, 0.85, 32), new MeshBasicMaterial({ color: 0xffe14d, transparent: true, opacity: 0.8, blending: AdditiveBlending, depthWrite: false, side: DoubleSide }));
    mk.rotation.x = -Math.PI / 2;
    mk.renderOrder = 5;
    this.scene.add(mk);
  }

  // ---------- 後半の手（白い手袋）と、つかんでいる玉 ----------
  buildHand() {
    const g = this.hand = new Group();
    const glove = new MeshStandardMaterial({ color: 0xfbf8f0, emissive: 0x1c1c1c, roughness: 0.65, metalness: 0, transparent: true, opacity: 0.86 });
    const cuffMat = new MeshStandardMaterial({ color: 0xe6e1d6, emissive: 0x181818, roughness: 0.8, transparent: true, opacity: 0.86, side: DoubleSide });
    this.gloveMats = [glove, cuffMat];
    // 手のひらは玉の少し上・奥寄り。指を下へのばして玉をつまむ
    const palm = new Mesh(new SphereGeometry(1, 20, 14), glove);
    palm.scale.set(1.15, 0.38, 1.2);
    palm.rotation.x = -0.35;
    palm.position.set(0, 2.25, 0.35);
    g.add(palm);
    const cuff = new Mesh(new CylinderGeometry(0.78, 0.88, 1.2, 18), cuffMat);
    cuff.rotation.x = Math.PI / 2 - 0.35;
    cuff.position.set(0, 2.75, 1.85);
    g.add(cuff);
    this.fingers = [];
    const fgeo = new CapsuleGeometry(0.22, 0.95, 4, 10);
    for (let k = 0; k < 4; k++) {
      const pivot = new Group();
      pivot.position.set(-0.72 + k * 0.48, 2.0 - Math.abs(k - 1.5) * 0.05, -0.6);
      const f = new Mesh(fgeo, glove);
      f.rotation.x = Math.PI / 2;
      f.position.z = -0.65;
      pivot.add(f);
      pivot.rotation.z = (k - 1.5) * -0.12;
      pivot.userData.base = -1.05 + Math.abs(k - 1.5) * 0.08;
      pivot.rotation.x = pivot.userData.base;
      g.add(pivot);
      this.fingers.push(pivot);
    }
    const tp = new Group();
    tp.position.set(-1.0, 2.0, 0.2);
    const th = new Mesh(new CapsuleGeometry(0.24, 0.75, 4, 10), glove);
    th.rotation.x = Math.PI / 2;
    th.position.z = -0.55;
    tp.add(th);
    tp.rotation.set(-0.9, 0.6, 0);
    tp.userData.base = -0.9;
    g.add(tp);
    this.thumb = tp;
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    // 手は奥から差し出す（手首が奥、指先が手前）。玉が手のひらに隠れないように
    this.handPivot = new Group();
    g.rotation.y = Math.PI;
    this.handPivot.add(g);
    this.handPivot.visible = false;
    this.scene.add(this.handPivot);
    // つかんでいる玉（物理には入っていない見た目だけの玉）
    // 手の中の玉は少し金色に光らせて、どれをつかんでいるか分かるように
    const hbMat = this.balls.material.clone();
    hbMat.color.set(0xfff0c0);
    hbMat.emissive = new Color(0x5a4210);
    const hb = this.handBalls = new InstancedMesh(this.balls.geometry, hbMat, HAND_MAX);
    hb.instanceMatrix.setUsage(DynamicDrawUsage);
    hb.castShadow = true;
    hb.frustumCulled = false;
    hb.count = 0;
    this.scene.add(hb);
    // 置いたときに玉が乗るところ（影の丸。下へ落ちる玉ほど赤い）
    const dm = new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false, side: DoubleSide });
    const dots = this.handDots = new InstancedMesh(new RingGeometry(0.22, 0.44, 24), dm, HAND_MAX);
    dots.instanceMatrix.setUsage(DynamicDrawUsage);
    dots.frustumCulled = false;
    dots.renderOrder = 4;
    const white = new Color(1, 1, 1);
    for (let i = 0; i < HAND_MAX; i++) dots.setColorAt(i, white);
    dots.count = 0;
    this.scene.add(dots);
    this._m = new Matrix4();
    this._c = new Color();
  }

  updateHand(h, dt) {
    const g = this.handPivot;
    if (!h) { g.visible = false; this.handBalls.count = 0; this.handDots.count = 0; return; }
    const n = h.n, pts = h.pts;
    // つかんでいる玉：つかみ直しの間は少しずつ増える
    const shown = h.ready >= 1 ? n : Math.floor(h.ready * n);
    const m = this._m, hb = this.handBalls;
    let k = 0;
    for (let i = 0; i < shown && i < pts.length; i++) {
      m.makeTranslation(pts[i][0], h.top, pts[i][1]);
      hb.setMatrixAt(k++, m);
    }
    hb.count = k;
    hb.instanceMatrix.needsUpdate = true;
    // 落ちる先
    const dots = this.handDots;
    k = 0;
    if (h.ready >= 1) {
      for (let i = 0; i < pts.length; i++) {
        const drop = h.top - pts[i][2];
        m.makeRotationX(-Math.PI / 2);
        m.setPosition(pts[i][0], pts[i][2] - R * 0.55, pts[i][1]);
        dots.setMatrixAt(k, m);
        // そっと置ける玉は黄色、高いところから落ちる玉ほど赤
        const r = Math.min(1, Math.max(0, (drop - 0.2) / 1.2));
        this._c.setRGB(1, 0.9 - r * 0.75, 0.25 - r * 0.2);
        dots.setColorAt(k, this._c);
        k++;
      }
    }
    dots.count = k;
    dots.instanceMatrix.needsUpdate = true;
    if (dots.instanceColor) dots.instanceColor.needsUpdate = true;
    // 手袋：玉の真上。数が多いほど大きく開く
    let rad = 0;
    for (let i = 0; i < pts.length; i++) rad = Math.max(rad, Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]));
    const sc = 1.05 + rad * 0.2;
    g.visible = true;
    g.scale.setScalar(sc);
    const lift = h.open * 1.0 + (1 - Math.min(1, h.ready * 1.5)) * 0.5;
    // 指先が玉のかたまりの奥の端にかかるように（手前の玉が見えるように）
    g.position.set(pts[0][0], h.top + 0.1 + lift, pts[0][1] - rad * 0.8 - 0.75 * sc);
    // 離した直後は指を開く
    const open = h.open;
    for (const f of this.fingers) f.rotation.x = f.userData.base * (1 - 0.55 * open);
    this.thumb.rotation.x = this.thumb.userData.base * (1 - 0.5 * open);
  }

  /**
   * st: { world, phase, lever(0〜1), landY（落ちる先の高さ）, shake, camMode, heapTop, hand }
   */
  update(st, dt) {
    this.t += dt;
    const w = st.world;
    // 玉
    const arr = this.balls.instanceMatrix.array;
    const n = Math.min(w.n, this.balls.instanceMatrix.count);
    for (let i = 0; i < n; i++) {
      const o = i * 16;
      arr[o] = 1; arr[o + 1] = 0; arr[o + 2] = 0; arr[o + 3] = 0;
      arr[o + 4] = 0; arr[o + 5] = 1; arr[o + 6] = 0; arr[o + 7] = 0;
      arr[o + 8] = 0; arr[o + 9] = 0; arr[o + 10] = 1; arr[o + 11] = 0;
      arr[o + 12] = w.x[i]; arr[o + 13] = w.y[i]; arr[o + 14] = w.z[i]; arr[o + 15] = 1;
    }
    this.balls.count = n;
    this.balls.instanceMatrix.needsUpdate = true;
    // 箱
    this.box.position.set(w.bx, 0, w.bz);
    // レバー
    this.lever.rotation.x = 0.25 - (st.lever || 0) * 0.6;
    // 目印
    if (st.landY != null && st.showMarker) {
      this.marker.visible = true;
      this.marker.position.set(SPOUT.x, st.landY + 0.06, SPOUT.z);
      const p = 0.85 + Math.sin(this.t * 8) * 0.15;
      this.marker.scale.set(p, p, p);
    } else this.marker.visible = false;
    // ランプ
    const fever = st.phase === 'play' || st.phase === 'countdown';
    this.lamps.forEach((l, i) => {
      const on = fever ? (Math.floor(this.t * 10) + i) % 4 < 2 : (Math.floor(this.t * 2) + i) % 7 === 0;
      const hue = fever ? ((i * 40 + this.t * 200) % 360) / 360 : 0.12;
      l.material.color.setHSL(hue, 1, on ? 0.6 : 0.12);
    });
    // 盤面は 1 秒に 15 回描き直す
    this.faceT -= dt;
    if (this.faceT <= 0) { this.faceT = 1 / 15; this.drawFace(st.phase); }
    this.updateHand(st.hand, dt);
    // カメラ：箱を少し追いかける（斜め上から見下ろす）。後半は箱に寄る
    const cam = this.camera;
    let look, pitch, d;
    if (st.camMode === 'hand') {
      const top = Math.max(BOX.h, Math.min(BOX.h + 7, st.heapTop || 0));
      look = new Vector3(w.bx, (BOX.h + top) / 2 + (this.portrait ? 0.4 : 0.8), w.bz + 0.4);
      pitch = 0.95;
      d = this.handDist || 20;
    } else {
      const k = this.portrait ? 0.7 : 0.3;
      look = new Vector3(w.bx * k, this.portrait ? 6.6 : 7.4, w.bz * 0.2 - 1);
      pitch = 0.6;  // 見下ろす角度（ラジアン）
      d = this.camDist || 30;
    }
    const pos = new Vector3(look.x, look.y + Math.sin(pitch) * d, look.z + Math.cos(pitch) * d);
    if (!this.camInit) { cam.position.copy(pos); this.camLook.copy(look); this.camInit = true; }
    const a = 1 - Math.exp(-dt * 6);
    cam.position.lerp(pos, a);
    this.camLook.lerp(look, a);
    if (st.shake > 0) {
      cam.position.x += (Math.random() - 0.5) * st.shake * 0.08;
      cam.position.y += (Math.random() - 0.5) * st.shake * 0.08;
    }
    cam.lookAt(this.camLook);
  }

  render() { this.renderer.render(this.scene, this.camera); }
}

function rr(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
