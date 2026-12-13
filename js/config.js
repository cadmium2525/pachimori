// ゲームの決まりごと（長さの単位は玉の直径 = 1 = 11mm、y が上）
import { R } from './physics3d.js';

// ドル箱（内のり）：本物のドル箱（約 34×23×9cm）と同じくらいの比率
export const BOX = { w: 12, d: 8, h: 3.5, wall: 0.6 };
export const BOX_HALF_W = BOX.w / 2 + BOX.wall;   // 外のり（半分）
export const BOX_HALF_D = BOX.d / 2 + BOX.wall;
export const FLOOR_Y = -4.2;                     // ホールの床

// 玉の出口（下皿）。箱はこの真下に、箱の中のどこでも来るように動ける
export const SPOUT = { x: 0, y: 11, z: 0 };
export const BOX_RANGE_X = BOX.w / 2 - R - 0.1;
export const BOX_RANGE_Z = BOX.d / 2 - R - 0.1;

export const POUR_TIME = 30;   // 前半：台から玉を出す
export const HAND_TIME = 45;   // 後半：手で玉をのせる
export const GAME_TIME = POUR_TIME + HAND_TIME;
export const HAND_MAX = 15;    // 手で一度につかめる玉の数
export const HAND_START = 5;   // 最初につかむ数
export const SPILL_LIMIT = 40;    // こぼしてよい玉の数
export const CM_PER_UNIT = 1.1;   // パチンコ玉は直径 11mm

// 称号（盛り玉の数）
// 目安（ボットで測定）：前半だけ ≈ 480、後半に 1 玉ずつ ≈ 520、3〜5 玉ずつ ≈ 590〜620、
// 8〜10 玉ずつ ≈ 630〜640（こぼれ上限ぎりぎり）
export const RANKS = [
  [0, '見習い', '玉はまだ箱になじんでいない'],
  [400, '常連さん', '箱の重みがわかってきた'],
  [480, 'ドル箱持ち', '店員さんに顔を覚えられた'],
  [540, '盛り職人', 'その手つき、ただ者ではない'],
  [590, '山盛り名人', 'ホール中がざわついている'],
  [630, '伝説の盛り師', '語り継がれる山だ'],
  [670, '盛りの神', 'もはや芸術'],
];

export function rankOf(score) {
  let r = RANKS[0];
  for (const k of RANKS) if (score >= k[0]) r = k;
  return r;
}
