// 「🔭 AIで調べる」：言葉をAIにWeb検索してもらい、その星と、そこから枝分かれする言葉の星をつなぐ。
// 枝の言葉がすでに宇宙にあればその星につなぎ、なければ「まだ知らない星」として置く。
// 枝の星を開いて、もう一度押すと、そこからまた枝が伸びる。
import { useEffect, useState, useSyncExternalStore } from 'react';
import { aiTargetStar, useCosmos } from '../store/useCosmos';
import { plainText } from '../lib/knowledge';
import { aiQuota, aiSearch, searchEntryPoints, type AiQuota, type AiSearchOutcome } from '../ai/search';
import { spawnPosition, viewBasis } from '../lib/sceneApi';
import { openStar } from './Panels';
import { track } from '../lib/analytics';

// 今月の回数（どのボタンからも同じものを見る）。アプリを開いて最初に1回だけ読み、調べるたびに更新する
let quotaNow: AiQuota | null = null;
let quotaLoaded = false;
const listeners = new Set<() => void>();
function setQuota(q: AiQuota | null) {
  quotaNow = q;
  listeners.forEach((l) => l());
}
function useQuota() {
  const q = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => quotaNow,
  );
  useEffect(() => {
    if (quotaLoaded) return;
    quotaLoaded = true;
    void aiQuota().then((x) => x && setQuota(x));
  }, []);
  return q;
}

const NAME_ORIGIN = '名前の由来';

export function AiSearchButton({ query, targetId, primary }: { query: string; targetId: string | null; primary?: boolean }) {
  const applyAiSearch = useCosmos((s) => s.applyAiSearch);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  // 星に「名前の由来」がすでにあるとき、足す前に見せて選んでもらう
  const [overlap, setOverlap] = useState<{ outcome: Extract<AiSearchOutcome, { ok: true }>; have: string[]; incoming: string[] } | null>(null);
  const quota = useQuota();
  const left = quota ? Math.max(0, quota.limit - quota.used) : null;

  const run = async () => {
    setLoading(true);
    setMessage(null);
    const outcome = await aiSearch(query).catch((): AiSearchOutcome => ({ ok: false, code: 'network', message: 'AIにつながりませんでした。' }));
    setLoading(false);
    if (outcome.quota) setQuota(outcome.quota);
    track(outcome.ok ? 'ai_search_done' : 'ai_search_failed', outcome.ok ? { from: targetId ? 'star' : 'search' } : { code: outcome.code });
    if (!outcome.ok) {
      setMessage({ text: outcome.message, error: true });
      return;
    }
    const s = useCosmos.getState();
    const target = aiTargetStar(s.nodes, outcome.result, targetId);
    const byId = new Map(s.nodes.map((n) => [n.id, n]));
    const have = target ? s.statements.filter((st) => st.starId === target.id && st.topic === NAME_ORIGIN).map((st) => plainText(st.text, byId)) : [];
    const incoming = outcome.result.statements.filter((st) => st.topic === NAME_ORIGIN && !have.includes(st.text)).map((st) => st.text);
    if (have.length > 0 && incoming.length > 0) {
      setOverlap({ outcome, have, incoming });
      return;
    }
    apply(outcome);
  };

  const apply = (outcome: Extract<AiSearchOutcome, { ok: true }>, skipTopics: string[] = []) => {
    setOverlap(null);
    const { id, added, linked } = applyAiSearch(outcome.result, targetId, spawnPosition(), viewBasis(), skipTopics);
    if (outcome.searchEntryPoint) searchEntryPoints.set(id, outcome.searchEntryPoint);
    const parts = [added && `新しい言葉${added}個`, linked && `宇宙にある星${linked}個`].filter(Boolean).join('・');
    // 開いている星の画面なら、そのまま枝が見えるように視点を合わせ直す。検索画面からなら、できた星を開く
    if (targetId) useCosmos.getState().focusOn(id);
    else openStar(id);
    setMessage({ text: parts ? `${parts}とつながりました。光っている星を押すと、そこへ移れます。` : '新しくつながる言葉はありませんでした。', error: false });
  };

  return (
    <div className="wiki-suggest">
      <button className={primary ? 'primary' : 'small-btn'} disabled={loading} onClick={run}>
        {loading ? '🔭 調べています…（30秒ほどかかります）' : `🔭「${query.length > 14 ? query.slice(0, 14) + '…' : query}」をAIで調べる`}
      </button>
      {left !== null && <p className="muted small">今月あと{left}回（{quota!.limit === 300 ? '有料プラン' : '無料'}：月{quota!.limit}回まで）</p>}
      {overlap && (
        <div className="more-message" role="group" aria-label="名前の由来が重なっています">
          <p>この星には、もう「名前の由来」があります。AIが調べた由来も足しますか？</p>
          <p className="muted small">今ある由来</p>
          {overlap.have.map((x) => <p key={x} className="small">{x}</p>)}
          <p className="muted small">AIが調べた由来</p>
          {overlap.incoming.map((x) => <p key={x} className="small">{x}</p>)}
          <div className="modal-actions">
            <button className="small-btn" onClick={() => apply(overlap.outcome, [NAME_ORIGIN])}>AIの由来は足さない</button>
            <button className="small-btn" onClick={() => apply(overlap.outcome)}>両方残す</button>
          </div>
        </div>
      )}
      {message && <p className={`more-message${message.error ? ' is-error' : ''}`}>{message.text}</p>}
    </div>
  );
}

/** Google検索の候補（Geminiで調べたときだけ）。Googleの決まりで表示が必要とされている。アプリを開いている間だけ出す */
export function SearchEntry({ starId }: { starId: string }) {
  const entry = searchEntryPoints.get(starId);
  if (!entry) return null;
  // Googleから届いた表示用の部品。アプリの中身に触れられないよう、別の枠（sandbox）に閉じ込めて出す
  return <iframe className="search-entry" title="Google検索の候補" sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={`<base target="_blank">${entry}`} />;
}
