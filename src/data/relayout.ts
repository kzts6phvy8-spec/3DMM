// 使っている端末の星を、新しい並べ方（分野ごとの星団。src/lib/clusterLayout.ts）に1回だけ並べ直す。
// - 初期セットの登録済みの星は、新しく入れた端末と同じ位置へ動かす
// - それ以外の星（自分の星・まだ知らない星）と、自分で動かした星（placedByHand）は、
//   いちばん近くにあった初期セットの星について行く（その星との位置の関係はそのまま）
import type { CosmosData, Vec3 } from '../types';

export function relayoutStarter(data: CosmosData, fresh: CosmosData): { data: CosmosData; moved: number } {
  const freshPos = new Map<string, Vec3>();
  for (const n of fresh.nodes) if (n.status === 'known') freshPos.set(n.id, n.position);
  const isAnchor = (n: CosmosData['nodes'][number]) => n.status === 'known' && !n.placedByHand && freshPos.has(n.id);
  const anchors = data.nodes.filter(isAnchor);
  if (anchors.length === 0) return { data, moved: 0 };

  // 近くの目印の星を速く探すため、元の位置を格子に分けておく
  const CELL = 12;
  const cellKey = (p: Vec3) => `${Math.floor(p[0] / CELL)},${Math.floor(p[1] / CELL)},${Math.floor(p[2] / CELL)}`;
  const grid = new Map<string, number[]>();
  anchors.forEach((a, i) => {
    const k = cellKey(a.position);
    const list = grid.get(k);
    if (list) list.push(i);
    else grid.set(k, [i]);
  });
  const nearest = (p: Vec3): number => {
    const cx = Math.floor(p[0] / CELL);
    const cy = Math.floor(p[1] / CELL);
    const cz = Math.floor(p[2] / CELL);
    let best = -1;
    let bestD = Infinity;
    // まわりの格子から順に広げて探す（見つかった距離より遠い格子は見ない）
    for (let r = 0; r <= 8; r++) {
      for (let dx = -r; dx <= r; dx++)
        for (let dy = -r; dy <= r; dy++)
          for (let dz = -r; dz <= r; dz++) {
            if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) !== r) continue;
            for (const i of grid.get(`${cx + dx},${cy + dy},${cz + dz}`) ?? []) {
              const q = anchors[i].position;
              const d = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 + (q[2] - p[2]) ** 2;
              if (d < bestD) (bestD = d), (best = i);
            }
          }
      if (best >= 0 && Math.sqrt(bestD) <= r * CELL) break;
    }
    if (best >= 0) return best;
    // とても離れた星は、全部から探す
    anchors.forEach((a, i) => {
      const q = a.position;
      const d = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 + (q[2] - p[2]) ** 2;
      if (d < bestD) (bestD = d), (best = i);
    });
    return best;
  };

  let moved = 0;
  const nodes = data.nodes.map((n) => {
    let position: Vec3;
    if (isAnchor(n)) position = [...freshPos.get(n.id)!] as Vec3;
    else {
      const a = anchors[nearest(n.position)];
      const to = freshPos.get(a.id)!;
      position = [0, 1, 2].map((k) => to[k] + (n.position[k] - a.position[k])) as Vec3;
    }
    if (position.some((v, k) => Math.abs(v - n.position[k]) > 1e-6)) moved++;
    return { ...n, position };
  });
  return { data: { ...data, nodes }, moved };
}
