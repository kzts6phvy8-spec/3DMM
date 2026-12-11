// 画面の外にある「つながっている星」の案内（焦点の改善 E。2026-12-11）。
// 星を開いている間、見える範囲の外（カメラの後ろも含む）にある関連する星を8方向に分け、範囲の端に「矢印＋数」を出す。
// 押すと、その方向の星の一覧が出て、選ぶとその星へ移る（移動は既存の navigate。一覧のボタンは「つながっている星」と同じ部品）。
// 位置は毎コマ、カメラの今の向きと画面の今の大きさで計算し直す（指で回しても、画面を回しても追いかける）
import { memo, useMemo, useState, useSyncExternalStore } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useCosmos } from '../store/useCosmos';
import { neighborIds } from '../lib/neighbors';
import { hiddenStarIds } from '../lib/ownStars';
import { DIRECTION_NAMES, directionIndex, indicatorSpot, readViewRect } from '../lib/viewport';
import { NeighborChip } from './NeighborChip';

/** 案内のボタンの大きさ（指で押しやすい大きさ） */
const SIZE = 44;
/** 範囲の端から内側へずらす量。左右は、iPhoneの「端からなぞって戻る」操作とぶつからないよう少し多めに */
const INSET = { x: SIZE / 2 + 10, y: SIZE / 2 + 4 };
/** 見える範囲がこれより低いときは、案内を出さない（px） */
const MIN_ROOM = 140;

const pool: HTMLButtonElement[] = [];
/** 方向ごとの、画面の外にある星のID（ボタンを押したときに一覧にする） */
const sectors: string[][] = Array.from({ length: 8 }, () => []);
/** いま案内が出ている場所（星の名前をここに重ねないため。CosmosScene の LabelProjector が読む） */
export const indicatorBoxes: { x1: number; x2: number; y1: number; y2: number }[] = [];

// 一覧の窓の状態（3D側と画面側の両方から使うので、小さな入れ物にしておく）
let openList: { dir: number; ids: string[] } | null = null;
const listeners = new Set<() => void>();
function setOpenList(v: typeof openList) {
  openList = v;
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const OffscreenIndicatorLayer = memo(function OffscreenIndicatorLayer() {
  return (
    <div className="offscreen-layer">
      {Array.from({ length: 8 }, (_, i) => (
        <button
          key={i}
          type="button"
          className="offscreen-indicator"
          style={{ visibility: 'hidden' }}
          onClick={() => {
            const ids = [...sectors[i]];
            if (ids.length) setOpenList({ dir: i, ids });
          }}
          ref={(el) => {
            if (el) pool[i] = el;
          }}
        >
          <svg className="offscreen-arrow" viewBox="0 0 12 12" width="14" height="14" aria-hidden="true">
            {/* 右向きの矢印。方向に合わせて回す */}
            <path d="M1.5 6 H10 M6.5 2.5 L10 6 L6.5 9.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span className="offscreen-count" />
        </button>
      ))}
    </div>
  );
});

/** 押した方向にある星の一覧（近い順）。選ぶとその星へ移る。詳細パネルより手前に出すため、案内の層の外（App）に置く */
export function OffscreenList() {
  const list = useSyncExternalStore(subscribe, () => openList);
  const nodes = useCosmos((s) => s.nodes);
  const selectedId = useCosmos((s) => s.selectedId);
  const navigate = useCosmos((s) => s.navigate);
  const [limit, setLimit] = useState(40);
  const items = useMemo(() => {
    if (!list) return [];
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const center = selectedId ? byId.get(selectedId)?.position : undefined;
    const out = list.ids.map((id) => byId.get(id)).filter((n): n is NonNullable<typeof n> => !!n);
    if (center) out.sort((a, b) => dist(a.position, center) - dist(b.position, center));
    return out;
  }, [list, nodes, selectedId]);
  if (!list || !selectedId) return null;
  return (
    <div className="offscreen-backdrop" onClick={() => setOpenList(null)}>
      <section className="offscreen-panel" role="dialog" aria-label="画面の外にある、つながっている星" onClick={(e) => e.stopPropagation()}>
        <header className="offscreen-panel-head">
          <span>{DIRECTION_NAMES[list.dir]}の方向にある星（{items.length}）</span>
          <button type="button" className="small-btn ghost" onClick={() => setOpenList(null)} aria-label="閉じる">✕</button>
        </header>
        <div className="offscreen-panel-list">
          {items.slice(0, limit).map((n) => (
            <NeighborChip
              key={n.id}
              node={n}
              onPick={() => {
                setOpenList(null);
                setLimit(40);
                navigate(n.id);
              }}
            />
          ))}
          {items.length > limit && (
            <button type="button" className="neighbor-chip more" onClick={() => setLimit(limit + 80)}>ほか{items.length - limit}個</button>
          )}
        </div>
      </section>
    </div>
  );
}

const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

function hideAll() {
  for (const el of pool) if (el && el.style.visibility !== 'hidden') el.style.visibility = 'hidden';
  for (const s of sectors) s.length = 0;
  indicatorBoxes.length = 0;
}

/** 3D側：毎コマ、関連する星が見える範囲の中か外かを調べ、外の星を方向ごとに数えて案内を置く */
export function OffscreenProjector() {
  const gl = useThree((st) => st.gl);
  const selectedId = useCosmos((s) => s.selectedId);
  const statements = useCosmos((s) => s.statements);
  const relations = useCosmos((s) => s.relations);
  const nodes = useCosmos((s) => s.nodes);
  const ownOnly = useCosmos((s) => s.ownOnly);
  // 関連する星（「自分の星だけ表示」で隠れている星は、画面に出ていないので案内しない。データからは何も外さない）
  const targets = useMemo(() => {
    if (!selectedId) return [];
    const hidden = hiddenStarIds(nodes, ownOnly, selectedId);
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const out: { id: string; p: THREE.Vector3 }[] = [];
    for (const id of neighborIds(selectedId, { statements, relations, nodes })) {
      const n = byId.get(id);
      if (n && id !== selectedId && !hidden?.has(id)) out.push({ id, p: new THREE.Vector3(...n.position) });
    }
    return out;
  }, [selectedId, statements, relations, nodes, ownOnly]);
  const v = useMemo(() => new THREE.Vector3(), []);
  const last = useMemo(() => ({ key: '', targets: null as unknown }), []);
  useFrame(({ camera, size }) => {
    const { mode, overlay } = useCosmos.getState();
    if (!selectedId || mode !== 'view' || overlay || targets.length === 0) {
      if (last.key !== 'off') hideAll();
      last.key = 'off';
      if (openList && !selectedId) setOpenList(null);
      return;
    }
    const rect = readViewRect(gl.domElement);
    // 詳細パネルを大きく広げていて、星の見える範囲がほとんどないときは出さない（狭い帯に矢印が重なって押せないため）
    if (rect.bottom - rect.top < MIN_ROOM) {
      if (last.key !== 'off') hideAll();
      last.key = 'off';
      return;
    }
    const key = `${camera.matrixWorld.elements.join(',')}|${camera.projectionMatrix.elements.join(',')}|${size.width}x${size.height}|${rect.top},${rect.bottom},${rect.left},${rect.right}`;
    if (key === last.key && targets === last.targets) return;
    last.key = key;
    last.targets = targets;
    for (const s of sectors) s.length = 0;
    const cx = (rect.left + rect.right) / 2;
    const cy = (rect.top + rect.bottom) / 2;
    for (const t of targets) {
      // カメラから見た位置（後ろにある星も、正しい向きを指せるように）
      v.copy(t.p).applyMatrix4(camera.matrixWorldInverse);
      const behind = v.z > -0.1;
      let dx: number;
      let dy: number;
      if (!behind) {
        v.copy(t.p).project(camera);
        const sx = ((v.x + 1) / 2) * size.width;
        const sy = ((1 - v.y) / 2) * size.height;
        if (sx >= rect.left && sx <= rect.right && sy >= rect.top && sy <= rect.bottom) continue; // 見えている
        dx = sx - cx;
        dy = sy - cy;
      } else {
        // カメラの後ろ：カメラから見た左右・上下の向きで示す
        dx = v.x;
        dy = -v.y;
        if (Math.abs(dx) + Math.abs(dy) < 1e-6) dy = 1;
      }
      sectors[directionIndex(dx, dy)].push(t.id);
    }
    indicatorBoxes.length = 0;
    for (let i = 0; i < 8; i++) {
      const el = pool[i];
      if (!el) continue;
      const n = sectors[i].length;
      if (n === 0) {
        if (el.style.visibility !== 'hidden') el.style.visibility = 'hidden';
        continue;
      }
      const spot = indicatorSpot(i, rect, INSET);
      const text = String(n);
      const count = el.lastElementChild as HTMLElement;
      if (count.textContent !== text) count.textContent = text;
      el.setAttribute('aria-label', `${DIRECTION_NAMES[i]}の画面の外に、つながっている星が${n}個`);
      el.style.transform = `translate3d(${Math.round(spot.x)}px, ${Math.round(spot.y)}px, 0) translate(-50%, -50%)`;
      (el.firstElementChild as SVGElement).style.transform = `rotate(${-i * 45}deg)`;
      el.style.visibility = 'visible';
      indicatorBoxes.push({ x1: spot.x - SIZE / 2 - 4, x2: spot.x + SIZE / 2 + 4, y1: spot.y - SIZE / 2 - 4, y2: spot.y + SIZE / 2 + 4 });
    }
  });
  return null;
}
