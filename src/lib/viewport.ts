// 「焦点」の計算（2026-12-11 あなたが決定：B＋E）。
// - 星が実際に見えている範囲（上のバーの下〜詳細パネルの上、左右の安全領域の内側）を、画面の部品の位置から読む
// - 関連する星が、その範囲に入るカメラの距離を正確に求める（引きすぎないよう上限あり）
// - 範囲の外にある関連する星を、8方向に振り分ける（画面端の案内に使う）
// 星の位置やデータには触れない（見せ方の計算だけ）
import type { Vec3 } from '../types';

/**
 * カメラを引く距離の上限：近い順に FOCUS_NEAR_COUNT 個の星が入る距離の、この倍まで。
 * 暫定の値（2026-12-11）。実機で「近い星の名前が読めるか」「画面外の星を案内からたどれるか」を見て調整する
 */
export const FOCUS_ZOOM_CAP = 2.5;
/** 上限の基準にする、近い星の数 */
export const FOCUS_NEAR_COUNT = 30;
/** 見える範囲の端から、星を収める内側の余白（px）。名前の分と、端の案内の分 */
export const FOCUS_MARGIN = { x: 56, top: 40, bottom: 40 };
/** 焦点を合わせたときの、いちばん近い距離 */
const MIN_DISTANCE = 9;

/** 画面の中で星が見えている範囲（canvas の左上からの px） */
export interface ViewRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

let safeProbe: HTMLDivElement | null = null;
/** 左右の安全領域（横向きのときのノッチ）。CSS の env() を、目に見えない要素で数値にして読む */
function safeSides(): { left: number; right: number } {
  if (typeof document === 'undefined') return { left: 0, right: 0 };
  if (!safeProbe) {
    safeProbe = document.createElement('div');
    safeProbe.style.cssText =
      'position:fixed;visibility:hidden;pointer-events:none;top:0;left:0;width:0;height:0;padding-left:env(safe-area-inset-left,0px);padding-right:env(safe-area-inset-right,0px)';
    document.body.appendChild(safeProbe);
  }
  const cs = getComputedStyle(safeProbe);
  return { left: parseFloat(cs.paddingLeft) || 0, right: parseFloat(cs.paddingRight) || 0 };
}

let cache: { at: number; canvas: HTMLElement; rect: ViewRect } | null = null;
/**
 * 星が見えている範囲を、画面の部品の位置から読む（同じコマの中で何度呼んでも、読むのは1回）。
 * 上：上のバーの下端 ／ 下：詳細パネルの上端（なければ下のメニューの上端、それもなければ画面の下端） ／ 左右：安全領域の内側
 */
export function readViewRect(canvas: HTMLElement): ViewRect {
  const now = performance.now();
  if (cache && cache.canvas === canvas && now - cache.at < 12) return cache.rect;
  const c = canvas.getBoundingClientRect();
  const bar = document.querySelector('.topbar')?.getBoundingClientRect();
  const sheet = document.querySelector('.sheet')?.getBoundingClientRect();
  const bottomBar = document.querySelector('.bottombar')?.getBoundingClientRect();
  const safe = safeSides();
  let top = bar ? bar.bottom - c.top : 0;
  let bottom = c.height;
  if (sheet && sheet.height > 0) bottom = Math.min(bottom, sheet.top - c.top);
  else if (bottomBar && bottomBar.height > 0) bottom = Math.min(bottom, bottomBar.top - c.top);
  // 見える範囲がほとんどないとき（パネルを大きく広げたときなど）も、星を置く場所として最低限の高さは残す
  if (bottom - top < 60) bottom = Math.min(c.height, top + 60);
  const rect = { left: safe.left, top, right: c.width - safe.right, bottom };
  cache = { at: now, canvas, rect };
  return rect;
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: Vec3): Vec3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/**
 * 関連する星が、見える範囲に入るカメラの距離を求める。
 * 選んだ星は見える範囲の真ん中に置く（CosmosScene の ViewShift）。カメラの向き（back：星からカメラへの向き）は変えない。
 * 星ごとに「上下左右それぞれの余白に入る距離」を正確に計算し（遠近も含む）、
 * 近い FOCUS_NEAR_COUNT 個が入る距離の FOCUS_ZOOM_CAP 倍を上限に、入るだけ入れる。入らない星は画面端の案内で示す
 */
export function focusDistance(opts: {
  center: Vec3;
  points: Vec3[];
  back: Vec3;
  worldUp: Vec3;
  fovDeg: number;
  canvasHeight: number;
  rect: ViewRect;
}): number {
  const { center, points, rect } = opts;
  if (points.length === 0) return MIN_DISTANCE;
  const back = norm(opts.back);
  let right = cross(opts.worldUp, back);
  if (Math.hypot(...right) < 1e-6) right = cross([0, 0, 1], back);
  right = norm(right);
  const up = cross(back, right);
  // 1px が、カメラから距離1のところで何に当たるか（焦点距離 px）
  const f = opts.canvasHeight / 2 / Math.tan((opts.fovDeg * Math.PI) / 360);
  const w = rect.right - rect.left;
  const h = rect.bottom - rect.top;
  // 星を置く位置（範囲の真ん中）から、上下左右の端まで（余白を除く。狭いときは余白を縮める）
  const roomX = Math.max(20, w / 2 - Math.min(FOCUS_MARGIN.x, w / 4));
  const roomUp = Math.max(20, h / 2 - Math.min(FOCUS_MARGIN.top, h / 4));
  const roomDown = Math.max(20, h / 2 - Math.min(FOCUS_MARGIN.bottom, h / 4));
  const need = points
    .map((p) => {
      const o = sub(p, center);
      const x = dot(o, right);
      const y = dot(o, up);
      const z = dot(o, back); // カメラ側がプラス
      const dx = (f * Math.abs(x)) / roomX;
      const dy = (f * Math.abs(y)) / (y >= 0 ? roomUp : roomDown);
      // 星の手前（カメラ側）にある星は、カメラにより近いので大きくずれて見える。その分も足す
      return { dist: Math.hypot(...o), d: Math.max(z + Math.max(dx, dy), z + 1) };
    })
    .sort((a, b) => a.dist - b.dist);
  let near = MIN_DISTANCE;
  let all = MIN_DISTANCE;
  need.forEach((n, i) => {
    if (i < FOCUS_NEAR_COUNT) near = Math.max(near, n.d);
    all = Math.max(all, n.d);
  });
  return Math.max(MIN_DISTANCE, Math.min(all, near * FOCUS_ZOOM_CAP));
}

/** 8方向（右から反時計回り：右・右上・上・左上・左・左下・下・右下） */
export const DIRECTION_NAMES = ['右', '右上', '上', '左上', '左', '左下', '下', '右下'];

/** 画面上の向き（右が +x、下が +y）を、8方向の番号にする */
export function directionIndex(dx: number, dy: number): number {
  const a = Math.atan2(-dy, dx); // 上向きをプラスの角度にする
  return ((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8;
}

/** 方向ごとの案内を置く位置（見える範囲の端。角は角に、辺は辺の真ん中に。毎回同じ場所に出るように） */
export function indicatorSpot(i: number, rect: ViewRect, inset: { x: number; y: number }): { x: number; y: number } {
  const l = rect.left + inset.x;
  const r = rect.right - inset.x;
  const t = rect.top + inset.y;
  const b = rect.bottom - inset.y;
  const cx = (l + r) / 2;
  const cy = (t + b) / 2;
  const xs = [r, r, cx, l, l, l, cx, r];
  const ys = [cy, t, t, t, cy, b, b, b];
  return { x: xs[i], y: ys[i] };
}
