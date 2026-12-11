// 初期セットの星の配置を決める（画面から独立した計算）。
// 1. 分野（カテゴリー）ごとに星団を作り、星団どうしの間をあける
// 2. つながり（記述のリンク）の多い分野どうしを隣に置く
// 3. 星の多い分野は、中のつながりで小さなまとまり（小星団）に分ける
// 同じ入力なら毎回同じ配置になる（乱数は星のキーから作る）
import type { Vec3 } from '../types';

export interface LayoutStar {
  key: string;
  category: string;
  kind: string;
  /** 座標が決まっている星（動かさない） */
  position?: Vec3;
}

/** 星の間のつながり（星の番号の組） */
export type LayoutLink = [number, number];

/** 小星団に分ける大きさの目安 */
const SUB_MIN = 25;
const SUB_SPLIT = 220;
/** 星どうしの最小の間隔 */
const MIN = 3.0;
/** 分野の星団どうしのすき間 */
const CAT_GAP = 26;
/** 同じ分野の中の小星団どうしのすき間 */
const SUB_GAP = 3;

/** 文字列から決まった疑似乱数を作る（毎回同じ配置にするため） */
export function seeded(text: string): () => number {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

/** n個の星を入れる球の半径 */
const ballRadius = (n: number) => 2.4 * Math.cbrt(Math.max(1, n)) + 1.5;

/**
 * 分野の中の星を、中のつながりで小さなまとまりに分ける（ラベル伝播法：隣の多数派に合わせることを繰り返す）。
 * 小さすぎるまとまりは、いちばんつながりの多いまとまりに混ぜる。つながりのない星は種類ごとにまとめる
 */
function communities(members: number[], adj: Map<number, number>[], stars: LayoutStar[]): number[][] {
  if (members.length <= SUB_SPLIT) return [members];
  const inCat = new Set(members);
  const label = new Map<number, number>(members.map((i) => [i, i]));
  // 順番は星のキーから決める（毎回同じ結果にするため）
  const order = [...members].sort((a, b) => hash(stars[a].key) - hash(stars[b].key) || a - b);
  for (let round = 0; round < 20; round++) {
    let changed = 0;
    for (const i of order) {
      const score = new Map<number, number>();
      for (const [j, w] of adj[i]) if (inCat.has(j)) score.set(label.get(j)!, (score.get(label.get(j)!) ?? 0) + w);
      if (score.size === 0) continue;
      let best = label.get(i)!;
      let bestW = score.get(best) ?? 0;
      for (const [l, w] of score) if (w > bestW || (w === bestW && l < best)) (best = l), (bestW = w);
      if (best !== label.get(i)) (label.set(i, best), changed++);
    }
    if (changed === 0) break;
  }
  const groups = new Map<number, number[]>();
  for (const i of members) {
    const l = label.get(i)!;
    if (!groups.has(l)) groups.set(l, []);
    groups.get(l)!.push(i);
  }
  // 小さすぎるまとまりを、つながりの多い大きなまとまりへ混ぜる（大きい順に確定していく）
  const big = [...groups.values()].filter((g) => g.length >= SUB_MIN);
  const owner = new Map<number, number>();
  big.forEach((g, gi) => g.forEach((i) => owner.set(i, gi)));
  const loose: number[] = [];
  for (const g of groups.values()) {
    if (g.length >= SUB_MIN) continue;
    const score = new Map<number, number>();
    for (const i of g) for (const [j, w] of adj[i]) if (owner.has(j)) score.set(owner.get(j)!, (score.get(owner.get(j)!) ?? 0) + w);
    let best = -1;
    let bestW = 0;
    for (const [gi, w] of score) if (w > bestW || (w === bestW && gi < best)) (best = gi), (bestW = w);
    if (best >= 0) for (const i of g) big[best].push(i);
    else loose.push(...g);
  }
  // どこともつながらない星は、星の種類（人物・場所など）ごとにまとめる
  const byKind = new Map<string, number[]>();
  for (const i of loose) {
    if (!byKind.has(stars[i].kind)) byKind.set(stars[i].kind, []);
    byKind.get(stars[i].kind)!.push(i);
  }
  const result = [...big];
  for (const g of byKind.values()) {
    if (g.length >= SUB_MIN || result.length === 0) result.push(g);
    else result[0].push(...g);
  }
  // 大きすぎるまとまりは、つながりの多い星を中心にして、近い星ごとに分ける
  const out: number[][] = [];
  for (const g of result) out.push(...splitBig(g, adj, stars));
  return out.filter((g) => g.length > 0);
}

/**
 * 大きすぎるまとまりを分ける。中でつながりの多い星を中心に選び（中心どうしは隣り合わない）、
 * 中心から近い順（つながりをたどった歩数）に星を割り振る。たどり着けない星は、いちばん小さいまとまりへ
 */
function splitBig(g: number[], adj: Map<number, number>[], stars: LayoutStar[]): number[][] {
  if (g.length <= SUB_SPLIT * 1.5) return [g];
  const k = Math.round(g.length / SUB_SPLIT);
  const inG = new Set(g);
  const degree = (i: number) => {
    let d = 0;
    for (const [j, w] of adj[i]) if (inG.has(j)) d += w;
    return d;
  };
  const byDegree = [...g].sort((a, b) => degree(b) - degree(a) || hash(stars[a].key) - hash(stars[b].key));
  const seeds: number[] = [];
  const blocked = new Set<number>();
  for (const i of byDegree) {
    if (seeds.length >= k) break;
    if (blocked.has(i)) continue;
    seeds.push(i);
    blocked.add(i);
    for (const [j] of adj[i]) blocked.add(j);
  }
  // 中心から順に広げる。いちばん小さいまとまりから1つずつ広げるので、大きさがそろう
  const owner = new Map<number, number>();
  const parts: number[][] = seeds.map((s) => [s]);
  const queues: number[][] = seeds.map((s) => [s]);
  const head = seeds.map(() => 0);
  seeds.forEach((s, si) => owner.set(s, si));
  for (;;) {
    let pick = -1;
    for (let pi = 0; pi < parts.length; pi++)
      if (head[pi] < queues[pi].length && (pick < 0 || parts[pi].length < parts[pick].length)) pick = pi;
    if (pick < 0) break;
    const i = queues[pick][head[pick]++];
    for (const [j] of adj[i])
      if (inG.has(j) && !owner.has(j)) {
        owner.set(j, pick);
        parts[pick].push(j);
        queues[pick].push(j);
      }
  }
  for (const i of g)
    if (!owner.has(i)) {
      let min = 0;
      parts.forEach((p, pi) => p.length < parts[min].length && (min = pi));
      parts[min].push(i);
    }
  return parts;
}

function hash(text: string): number {
  return seeded(text)();
}

interface Ball {
  p: Vec3;
  r: number;
}

/**
 * 球どうしが重ならないように並べる。つながりの重い組ほど近づける。
 * pull：それぞれの球を、決まった向きへ少し引く（外の分野のある方向へ向けるため）
 */
function pack(balls: Ball[], weights: Map<string, number>, gap: number, iters: number, pull?: (i: number) => Vec3 | null) {
  const n = balls.length;
  if (n <= 1) return;
  const maxW = Math.max(1e-9, ...weights.values());
  const wantOf = (a: number, b: number) => balls[a].r + balls[b].r + gap * (1 + 3 * (1 - Math.sqrt((weights.get(`${a},${b}`) ?? 0) / maxW)));
  // 引っぱり（pull）がないときは、目標の距離から全体の形を一度に決めてから（古典的多次元尺度構成法）、細かく整える。
  // 球面に並べてから動かすだけだと、つながりの重い分野どうしが反対側に残ったまま動けなくなるため
  if (!pull && n >= 4) {
    const xs = mds(n, wantOf);
    for (let i = 0; i < n; i++) balls[i].p = xs[i];
  }
  for (let it = 0; it < iters; it++) {
    const cool = 1 - it / iters;
    const f: Vec3[] = balls.map(() => [0, 0, 0]);
    // どの組も「つながりの重さで決まる距離」へ近づける（重い組ほど近く、つながりのない組は遠く）
    for (let a = 0; a < n; a++)
      for (let b = a + 1; b < n; b++) {
        const sim = Math.sqrt((weights.get(`${a},${b}`) ?? 0) / maxW);
        const d = sub(balls[b].p, balls[a].p);
        const len = Math.hypot(...d) || 1e-6;
        const want = wantOf(a, b);
        const k = ((0.6 / n) * (0.2 + sim) * (len - want)) / len;
        for (let c = 0; c < 3; c++) {
          f[a][c] += d[c] * k;
          f[b][c] -= d[c] * k;
        }
      }
    // 全体を中心へ少し寄せる（ばらばらに飛ばないように）
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) f[i][c] -= balls[i].p[c] * 0.001;
    if (pull)
      for (let i = 0; i < n; i++) {
        const t = pull(i);
        if (t) for (let c = 0; c < 3; c++) f[i][c] += (t[c] - balls[i].p[c]) * 0.02;
      }
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) balls[i].p[c] += f[i][c] * (0.3 + cool);
    // 重なりをほどく（何度か繰り返す）
    for (let rep = 0; rep < 3; rep++)
      for (let i = 0; i < n; i++)
        for (let j = i + 1; j < n; j++) {
          const d = sub(balls[j].p, balls[i].p);
          const len = Math.hypot(...d) || 1e-6;
          const want = balls[i].r + balls[j].r + gap;
          if (len >= want) continue;
          const push = (want - len) / 2 / len;
          for (let c = 0; c < 3; c++) {
            balls[i].p[c] -= d[c] * push;
            balls[j].p[c] += d[c] * push;
          }
        }
  }
}

/**
 * 古典的多次元尺度構成法：組ごとの目標の距離に近くなる3次元の座標を、まとめて求める。
 * 距離の2乗の表を中心化し、固有値の大きい3つの向き（べき乗法で求める）を座標の軸にする
 */
function mds(n: number, dist: (a: number, b: number) => number): Vec3[] {
  const B = Array.from({ length: n }, () => new Float64Array(n));
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) B[a][b] = B[b][a] = dist(a, b) ** 2;
  const row = B.map((r) => r.reduce((t, v) => t + v, 0) / n);
  const all = row.reduce((t, v) => t + v, 0) / n;
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) B[a][b] = -0.5 * (B[a][b] - row[a] - row[b] + all);
  const out: Vec3[] = Array.from({ length: n }, () => [0, 0, 0]);
  for (let axis = 0; axis < 3; axis++) {
    // 決まった初めの向き（毎回同じ結果にするため）
    let v = Array.from({ length: n }, (_, i) => Math.sin((i + 1) * (axis + 1) * 1.7) + 0.1);
    let lambda = 0;
    for (let it = 0; it < 300; it++) {
      const w = B.map((r) => r.reduce((t, x, j) => t + x * v[j], 0));
      const norm = Math.hypot(...w) || 1;
      lambda = norm;
      v = w.map((x) => x / norm);
    }
    // 向きの符号をそろえる
    const sign = v.reduce((t, x) => t + x, 0) < 0 ? -1 : 1;
    const scale = Math.sqrt(Math.max(0, lambda)) * sign;
    for (let i = 0; i < n; i++) out[i][axis] = v[i] * scale;
    // 求めた向きを取り除いて、次の向きを探す
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) B[a][b] -= lambda * v[a] * v[b];
  }
  return out;
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/** 球面上に均等に並べた点（黄金角） */
function sphere(i: number, n: number, R: number): Vec3 {
  const y = n === 1 ? 0 : 1 - (2 * i) / (n - 1);
  const r = Math.sqrt(Math.max(0, 1 - y * y));
  const th = i * 2.399;
  return [Math.cos(th) * r * R, y * R, Math.sin(th) * r * R];
}

export interface ClusterLayoutResult {
  positions: Vec3[];
  /** 小星団の番号（星ごと） */
  group: number[];
}

/** 座標の指定がない星を、分野の星団・小星団に分けて置く */
export function clusterLayout(stars: LayoutStar[], links: LayoutLink[]): ClusterLayoutResult {
  const n = stars.length;
  const adj: Map<number, number>[] = stars.map(() => new Map());
  for (const [a, b] of links) {
    if (a === b) continue;
    adj[a].set(b, (adj[a].get(b) ?? 0) + 1);
    adj[b].set(a, (adj[a].get(b) ?? 0));
  }
  // 分野ごとの星（星の多い順）
  const catMembers = new Map<string, number[]>();
  stars.forEach((s, i) => {
    if (s.position) return;
    if (!catMembers.has(s.category)) catMembers.set(s.category, []);
    catMembers.get(s.category)!.push(i);
  });
  const cats = [...catMembers.keys()].sort((a, b) => catMembers.get(b)!.length - catMembers.get(a)!.length || a.localeCompare(b));

  // 分野の中を小星団に分け、小星団の大きさを決める
  const subs: { cat: number; members: number[]; ball: Ball }[] = [];
  const subOf = new Array<number>(n).fill(-1);
  cats.forEach((c, ci) => {
    for (const g of communities(catMembers.get(c)!, adj, stars)) {
      g.sort((a, b) => a - b);
      const si = subs.length;
      subs.push({ cat: ci, members: g, ball: { p: [0, 0, 0], r: ballRadius(g.length) } });
      for (const i of g) subOf[i] = si;
    }
  });

  // 分野どうし・小星団どうしのつながりの数
  const catW = new Map<string, number>();
  const subW = new Map<string, number>();
  const subToCat: Map<number, number>[] = subs.map(() => new Map());
  for (let i = 0; i < n; i++) {
    const si = subOf[i];
    if (si < 0) continue;
    for (const [j, w] of adj[i]) {
      const sj = subOf[j];
      if (sj < 0 || j < i) continue;
      const a = subs[si].cat;
      const b = subs[sj].cat;
      if (a !== b) {
        const k = a < b ? `${a},${b}` : `${b},${a}`;
        catW.set(k, (catW.get(k) ?? 0) + w);
        subToCat[si].set(b, (subToCat[si].get(b) ?? 0) + w);
        subToCat[sj].set(a, (subToCat[sj].get(a) ?? 0) + w);
      } else if (si !== sj) {
        const k = si < sj ? `${si},${sj}` : `${sj},${si}`;
        subW.set(k, (subW.get(k) ?? 0) + w);
      }
    }
  }

  // 分野の中で、小星団を並べる（外の分野の位置はまだ分からないので、まず中のつながりだけで）
  const catBalls: Ball[] = cats.map(() => ({ p: [0, 0, 0], r: 0 }));
  const layoutInside = (ci: number, pullDir?: (si: number) => Vec3 | null) => {
    const own = subs.map((s, si) => ({ s, si })).filter((x) => x.s.cat === ci);
    if (own.length === 1) {
      own[0].s.ball.p = [0, 0, 0];
    } else {
      if (!pullDir) {
        const R = ballRadius(own.reduce((t, x) => t + x.s.members.length, 0));
        own.forEach((x, k) => (x.s.ball.p = sphere(k, own.length, R * 0.6)));
      }
      const local = new Map<string, number>();
      own.forEach((x, a) =>
        own.forEach((y, b) => {
          if (b <= a) return;
          const k = x.si < y.si ? `${x.si},${y.si}` : `${y.si},${x.si}`;
          const w = subW.get(k);
          if (w) local.set(`${a},${b}`, w);
        }),
      );
      // 小星団どうしは、つながりがなくても寄せ集める（分野として1つのかたまりに見えるように）
      own.forEach((_, a) => own.forEach((__, b) => b > a && local.set(`${a},${b}`, (local.get(`${a},${b}`) ?? 0) + 0.5)));
      pack(
        own.map((x) => x.s.ball),
        local,
        SUB_GAP,
        pullDir ? 120 : 200,
        pullDir ? (k) => pullDir(own[k].si) : undefined,
      );
      // 中心をそろえる
      const c = [0, 1, 2].map((d) => own.reduce((t, x) => t + x.s.ball.p[d] * x.s.members.length, 0) / own.reduce((t, x) => t + x.s.members.length, 0));
      for (const x of own) for (let d = 0; d < 3; d++) x.s.ball.p[d] -= c[d];
    }
    catBalls[ci].r = Math.max(...own.map((x) => Math.hypot(...x.s.ball.p) + x.s.ball.r));
  };
  cats.forEach((_, ci) => layoutInside(ci));

  // 分野の星団を並べる：つながりの多い分野ほど近くに
  const total = cats.reduce((t, c) => t + catMembers.get(c)!.length, 0);
  const R0 = ballRadius(total) * 1.4;
  cats.forEach((_, ci) => (catBalls[ci].p = sphere(ci, cats.length, R0)));
  // つながりの数は、分野の大きさで割って比べる（大きい分野どうしばかりが近づかないように）
  const normW = new Map<string, number>();
  for (const [k, w] of catW) {
    const [a, b] = k.split(',').map(Number);
    normW.set(k, w / Math.sqrt(catMembers.get(cats[a])!.length * catMembers.get(cats[b])!.length));
  }
  pack(catBalls, normW, CAT_GAP, 600);

  // 小星団を、つながりの多い外の分野がある方向へ向けて並べ直す（分野の境目が、となりの分野とつながる星になる）
  cats.forEach((_, ci) => {
    layoutInside(ci, (si) => {
      const m = subToCat[si];
      if (m.size === 0) return null;
      const t: Vec3 = [0, 0, 0];
      let sum = 0;
      for (const [cj, w] of m) {
        const d = sub(catBalls[cj].p, catBalls[ci].p);
        const len = Math.hypot(...d) || 1;
        for (let c = 0; c < 3; c++) t[c] += (d[c] / len) * w;
        sum += w;
      }
      const len = Math.hypot(...t) || 1;
      const reach = catBalls[ci].r * Math.min(1, len / sum) * 0.8;
      return [(t[0] / len) * reach, (t[1] / len) * reach, (t[2] / len) * reach];
    });
  });
  // 並べ直して分野が大きくなったら、もう一度重ならないように並べる
  pack(catBalls, normW, CAT_GAP, 150);

  // 星を小星団の中に球状に散らす
  const pos: Vec3[] = stars.map((s, i) => {
    if (s.position) return [...s.position] as Vec3;
    const sb = subs[subOf[i]];
    const cb = catBalls[sb.cat];
    const rand = seeded(s.key);
    const u = rand() * 2 - 1;
    const th = rand() * Math.PI * 2;
    const rr = Math.cbrt(rand()) * sb.ball.r;
    const ru = Math.sqrt(1 - u * u);
    return [
      cb.p[0] + sb.ball.p[0] + Math.cos(th) * ru * rr,
      cb.p[1] + sb.ball.p[1] + u * rr,
      cb.p[2] + sb.ball.p[2] + Math.sin(th) * ru * rr,
    ];
  });
  separate(pos, stars.map((s) => !!s.position));
  // 全体の中心を原点にそろえる（カメラが宇宙の中心を向くように）
  const free = pos.filter((_, i) => !stars[i].position);
  if (free.length) {
    const c = [0, 1, 2].map((k) => free.reduce((t, p) => t + p[k], 0) / free.length);
    pos.forEach((p, i) => {
      if (!stars[i].position) for (let k = 0; k < 3; k++) p[k] -= c[k];
    });
  }
  return { positions: pos, group: subOf };
}

/** 近すぎる星を少しずつ押し離す（格子に分けて、近くの星どうしだけを比べる） */
function separate(pos: Vec3[], fixed: boolean[]) {
  // 番地 (x, y, z) を1つの数にする。各軸 ±16384 マスまで。2の53乗を超えないので、別の番地が同じ数にならない
  const OFF = 1 << 14;
  const keyOf = (x: number, y: number, z: number) => ((x + OFF) * 2 ** 15 + (y + OFF)) * 2 ** 15 + (z + OFF);
  for (let iter = 0; iter < 30; iter++) {
    const grid = new Map<number, number[]>();
    for (let i = 0; i < pos.length; i++) {
      const k = keyOf(Math.floor(pos[i][0] / MIN), Math.floor(pos[i][1] / MIN), Math.floor(pos[i][2] / MIN));
      const list = grid.get(k);
      if (list) list.push(i);
      else grid.set(k, [i]);
    }
    let moved = false;
    for (let i = 0; i < pos.length; i++) {
      const x0 = Math.floor(pos[i][0] / MIN);
      const y0 = Math.floor(pos[i][1] / MIN);
      const z0 = Math.floor(pos[i][2] / MIN);
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++)
          for (let dz = -1; dz <= 1; dz++) {
            const list = grid.get(keyOf(x0 + dx, y0 + dy, z0 + dz));
            if (!list) continue;
            for (const j of list) {
              if (j <= i) continue;
              const d0 = pos[j][0] - pos[i][0];
              const d1 = pos[j][1] - pos[i][1];
              const d2 = pos[j][2] - pos[i][2];
              const len = Math.hypot(d0, d1, d2) || 0.01;
              if (len >= MIN) continue;
              const push = (MIN - len) / 2 / len;
              moved = true;
              if (!fixed[i]) {
                pos[i][0] -= d0 * push;
                pos[i][1] -= d1 * push;
                pos[i][2] -= d2 * push;
              }
              if (!fixed[j]) {
                pos[j][0] += d0 * push;
                pos[j][1] += d1 * push;
                pos[j][2] += d2 * push;
              }
            }
          }
    }
    if (!moved) break;
  }
}
