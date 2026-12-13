#!/usr/bin/env node
/*
 * パチ盛り！の BGM・効果音を作るスクリプト。
 * 音はすべて「かなでる」（https://github.com/cadmium2525/mp4mp3 の daw/）のエンジンで、JSON から作る。
 *
 *   git clone https://github.com/cadmium2525/mp4mp3 ../mp4mp3
 *   node audio-src/build.mjs [--daw ../mp4mp3/daw]
 *
 *   audio-src/bgm/*.json … 曲（ループ用。最後の余韻を頭に重ねて、つなぎ目なしでくり返せるようにする）
 *   audio-src/se/*.json  … 効果音
 *   → assets/audio/*.mp3 に書き出す（ffmpeg が必要）
 */
import { readFileSync, writeFileSync, readdirSync, mkdirSync, unlinkSync } from 'node:fs';
import { join, dirname, basename, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const args = process.argv.slice(2);
const di = args.indexOf('--daw');
const daw = resolve(di >= 0 ? args[di + 1] : join(root, '..', 'mp4mp3', 'daw'));
const only = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--daw');

const imp = (p) => import(pathToFileURL(join(daw, p)).href);
const { renderSong } = await imp('js/engine/mix.js');
const { renderAnySfx } = await imp('js/engine/sfx.js');
const { encodeWav } = await imp('js/engine/wav.js');
const { validateSong } = await imp('js/engine/validate.js');
const { songBeats, secPerBeat } = await imp('js/engine/song.js');

const out = join(root, 'assets', 'audio');
mkdirSync(out, { recursive: true });

function ffmpeg(wav, mp3, extra) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', wav, ...extra, mp3], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`ffmpeg に失敗: ${mp3}`);
}

function peakOf(L, R) {
  let p = 0;
  for (let i = 0; i < L.length; i++) p = Math.max(p, Math.abs(L[i]), Math.abs(R[i]));
  return p;
}

const want = (name) => !only.length || only.includes(name);

// ---- BGM（ループ） ----
for (const f of readdirSync(join(here, 'bgm')).filter((f) => f.endsWith('.json')).sort()) {
  const name = basename(f, '.json');
  if (!want(name)) continue;
  const song = JSON.parse(readFileSync(join(here, 'bgm', f), 'utf8'));
  song.tail = 4; // 余韻まで描いてから、頭に折り返す
  const chk = validateSong(song);
  for (const e of chk.errors) console.error(`✗ ${name}: ${e}`);
  if (chk.errors.length) process.exit(1);
  const t0 = Date.now();
  const { L, R, sr } = renderSong(song);
  const loopLen = Math.round(songBeats(song) * secPerBeat(song) * sr);
  // ループ本体 + 頭の 0.5 秒（デコーダの終わりの詰め物でつなぎ目が欠けないように）
  const pad = Math.round(0.5 * sr);
  const oL = new Float32Array(loopLen + pad), oR = new Float32Array(loopLen + pad);
  oL.set(L.subarray(0, loopLen)); oR.set(R.subarray(0, loopLen));
  for (let i = loopLen; i < L.length; i++) { oL[i - loopLen] += L[i]; oR[i - loopLen] += R[i]; }
  for (let i = 0; i < pad; i++) { oL[loopLen + i] = oL[i]; oR[loopLen + i] = oR[i]; }
  const pk = peakOf(oL, oR);
  if (pk > 0.89) { const g = 0.89 / pk; for (let i = 0; i < oL.length; i++) { oL[i] *= g; oR[i] *= g; } }
  const wav = join(out, `${name}.tmp.wav`);
  writeFileSync(wav, encodeWav(oL, oR, sr, 24));
  ffmpeg(wav, join(out, `${name}.mp3`), ['-ar', '44100', '-c:a', 'libmp3lame', '-b:a', '128k']);
  unlinkSync(wav);
  console.log(`BGM ${name}.mp3  ループ ${(loopLen / sr).toFixed(3)} 秒  (${(Date.now() - t0) / 1000}s)`);
}

// ---- 効果音 ----
for (const f of readdirSync(join(here, 'se')).filter((f) => f.endsWith('.json')).sort()) {
  const name = basename(f, '.json');
  if (!want(name)) continue;
  const spec = JSON.parse(readFileSync(join(here, 'se', f), 'utf8'));
  const [L, R] = renderAnySfx(spec, 48000);
  // 末尾の無音を落とす
  let end = L.length;
  while (end > 1 && Math.abs(L[end - 1]) < 1e-4 && Math.abs(R[end - 1]) < 1e-4) end--;
  end = Math.min(L.length, end + 480);
  const wav = join(out, `${name}.tmp.wav`);
  writeFileSync(wav, encodeWav(L.subarray(0, end), R.subarray(0, end), 48000, 16));
  ffmpeg(wav, join(out, `se_${name}.mp3`), ['-ar', '44100', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '96k']);
  unlinkSync(wav);
  console.log(`SE  se_${name}.mp3  ${(end / 48000).toFixed(2)} 秒`);
}
