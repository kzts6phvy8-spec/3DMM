// 「つながっている星」のボタン1個分（星の画面の一覧と、画面外の星の案内の一覧で同じものを使う）
import type { KnowledgeNode } from '../types';
import { categoryColor } from '../lib/util';
import { displayName } from '../lib/knowledge';

export function NeighborChip({ node, onPick }: { node: KnowledgeNode; onPick: () => void }) {
  return (
    <button type="button" className={`neighbor-chip${node.status === 'unknown' ? ' is-unknown' : ''}`} onClick={onPick}>
      <span className="neighbor-dot" style={{ background: node.status === 'unknown' ? undefined : categoryColor(node.category) }} />
      {displayName(node)}
    </button>
  );
}
