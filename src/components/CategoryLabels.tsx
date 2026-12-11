// 分野の名前を、宇宙の中の星団の真ん中に大きく出す（遠くから見たときに、どこに何の分野があるか分かるように）。
// 近づくと薄くなって消える。星を開いている間・絞り込み中は出さない。
// 画面の部品は決まった数だけ作り、3D側（CategoryLabelProjector）が毎コマ位置を書きかえる
import { memo, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useCosmos } from '../store/useCosmos';
import { categoryColor } from '../lib/util';
import type { KnowledgeNode, Vec3 } from '../types';

/** 名前を出す分野の数の上限 */
const POOL = 40;
/** これより星の少ない分野は、名前を出さない */
const MIN_STARS = 15;

const pool: HTMLDivElement[] = [];
/** いま分野の名前が出ている場所（星の名前をここに重ねないため。CosmosScene の LabelProjector が読む） */
export const categoryLabelBoxes: { x1: number; x2: number; y1: number; y2: number }[] = [];

export interface CategoryCenter {
  name: string;
  center: Vec3;
  /** 星団の大きさ（中心から8割の星が入る距離） */
  radius: number;
  count: number;
}

/** 登録済みの星を分野ごとにまとめ、星団の中心と大きさを求める */
export function categoryCenters(nodes: KnowledgeNode[]): CategoryCenter[] {
  const groups = new Map<string, KnowledgeNode[]>();
  for (const n of nodes) {
    if (n.status !== 'known' || !n.category) continue;
    const g = groups.get(n.category);
    if (g) g.push(n);
    else groups.set(n.category, [n]);
  }
  const out: CategoryCenter[] = [];
  for (const [name, g] of groups) {
    if (g.length < MIN_STARS) continue;
    const c: Vec3 = [0, 1, 2].map((k) => g.reduce((t, n) => t + n.position[k], 0) / g.length) as Vec3;
    const ds = g.map((n) => Math.hypot(n.position[0] - c[0], n.position[1] - c[1], n.position[2] - c[2])).sort((a, b) => a - b);
    out.push({ name, center: c, radius: Math.max(4, ds[Math.floor(ds.length * 0.8)]), count: g.length });
  }
  // 星の多い分野ほど、重なったときに優先して出す
  return out.sort((a, b) => b.count - a.count).slice(0, POOL);
}

export const CategoryLabelLayer = memo(function CategoryLabelLayer() {
  return (
    <div className="category-label-layer" aria-hidden="true">
      {Array.from({ length: POOL }, (_, i) => (
        <div
          key={i}
          className="category-label"
          style={{ visibility: 'hidden' }}
          ref={(el) => {
            if (el) pool[i] = el;
          }}
        />
      ))}
    </div>
  );
});

export function CategoryLabelProjector() {
  const nodes = useCosmos((s) => s.nodes);
  const centers = useMemo(() => categoryCenters(nodes), [nodes]);
  // 宇宙全体の中心と大きさ（宇宙の外から見ているときだけ、分野の名前を出すため）
  const whole = useMemo(() => {
    const known = nodes.filter((n) => n.status === 'known');
    if (known.length === 0) return null;
    const c = [0, 1, 2].map((k) => known.reduce((t, n) => t + n.position[k], 0) / known.length) as Vec3;
    const ds = known.map((n) => Math.hypot(n.position[0] - c[0], n.position[1] - c[1], n.position[2] - c[2])).sort((a, b) => a - b);
    return { center: new THREE.Vector3(...c), radius: Math.max(10, ds[Math.floor(ds.length * 0.9)]) };
  }, [nodes]);
  const v = useMemo(() => new THREE.Vector3(), []);
  const last = useMemo(() => ({ key: '', centers: null as unknown }), []);
  useFrame(({ camera, size }) => {
    const { selectedId, mode, ownOnly, lineLit } = useCosmos.getState();
    const hideAll = (selectedId !== null && mode === 'view') || ownOnly || !!lineLit;
    const key = `${camera.matrixWorld.elements.join(',')}|${camera.projectionMatrix.elements.join(',')}|${size.width}x${size.height}|${hideAll}`;
    if (key === last.key && centers === last.centers) return;
    last.key = key;
    last.centers = centers;
    const cam = camera as THREE.PerspectiveCamera;
    const fovScale = size.height / (2 * Math.tan((cam.fov * Math.PI) / 360));
    const placed: { x1: number; x2: number; y1: number; y2: number }[] = [];
    let used = 0;
    // 宇宙の中にいる間は出さない（奥の星団の名前が、手前の星に重なって見えてしまうため）。外へ引くほど濃くなる
    const outside = whole ? Math.max(0, Math.min(1, (camera.position.distanceTo(whole.center) - whole.radius * 1.1) / (whole.radius * 0.6))) : 0;
    if (!hideAll && outside > 0)
      for (const c of centers) {
        if (used >= pool.length) break;
        v.set(...c.center);
        const dist = camera.position.distanceTo(v);
        // 星団の外から見ているときだけ出す（中に入ると薄くなって消える）
        const opacity = outside * Math.max(0, Math.min(0.9, (dist - c.radius * 1.3) / (c.radius * 1.5)));
        if (opacity < 0.05) continue;
        v.project(camera);
        if (v.z > 1 || v.z < -1) continue;
        const x = ((v.x + 1) / 2) * size.width;
        const y = ((1 - v.y) / 2) * size.height;
        // 見かけの大きさに合わせて文字を大きくする（遠すぎても小さすぎない）
        const fontSize = Math.max(13, Math.min(30, ((c.radius * fovScale) / Math.max(dist, 1)) * 0.35));
        const w = c.name.length * fontSize * 1.15 + 8;
        const box = { x1: x - w / 2, x2: x + w / 2, y1: y - fontSize * 0.7, y2: y + fontSize * 0.7 };
        if (box.x2 < 0 || box.x1 > size.width || box.y2 < 70 || box.y1 > size.height - 80) continue;
        if (placed.some((p) => box.x1 < p.x2 && box.x2 > p.x1 && box.y1 < p.y2 && box.y2 > p.y1)) continue;
        placed.push(box);
        const el = pool[used++];
        if (el.textContent !== c.name) el.textContent = c.name;
        el.style.color = categoryColor(c.name);
        el.style.fontSize = `${fontSize.toFixed(0)}px`;
        el.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0) translate(-50%, -50%)`;
        el.style.opacity = opacity.toFixed(2);
        el.style.visibility = 'visible';
      }
    categoryLabelBoxes.length = 0;
    categoryLabelBoxes.push(...placed);
    for (let i = used; i < pool.length; i++) if (pool[i] && pool[i].style.visibility !== 'hidden') pool[i].style.visibility = 'hidden';
  });
  return null;
}
