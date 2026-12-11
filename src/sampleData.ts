import type { CosmosData } from './types';
import { buildDataset, type SourceSpec, type StarSpec } from './data/buildDataset';
import { STARTER_RELATIONS, STARTER_STARS, STARTER_TRIVIA } from './data/starterSet';
import { STARTER_RELATIONS_2, STARTER_STARS_2 } from './data/starterSet2';

interface VitalData {
  stars: StarSpec[];
  /** 既にある初期セットの星に足す記述（キー → 記事名と文） */
  extra: Record<string, { wp: string; statements: { text: string }[] }>;
}

/**
 * 初期セット。
 * - 第1弾（約100個）・第2弾（約75個）：AIが用意。出典つき
 * - 第3弾（約900個）：Wikipedia「すべての言語版にあるべき項目の一覧」の記事の冒頭の文をそのまま使う
 *   （scripts/build_vital.py で作成。データは src/data/vital.json）
 * 出典のWikipedia記事は実在を確認済み。内容の一致は利用者が確認する。
 * - 第4弾（約8,700個）：同じ一覧の「1万の項目」版から、第1〜3弾にない項目を同じ決まりで作る
 *   （scripts/build_vital10k.py で作成。データは src/data/vital10k.json）
 * - 第5弾・第6弾（利用者のメモから作った星）は、2026-11-21に初期セットから外した（利用者の個人的なメモのため）。
 *   すでに入っている端末では、useCosmos の init で「自分の星」に変える（src/data/memoKeys.json）。
 *   初期セットの星に書き足されていたメモの文は、2026-11-26に利用者の指示で消した（mergeDataset.ts の fixMemoData）。
 * - 第7弾（約4,500個）：クイズ・雑学向けの分野（ことわざ・和菓子・年中行事・妖怪・恐竜など）。日本語版Wikipediaのカテゴリから集め、
 *   記事の冒頭の文をそのまま使う（scripts/fetch_trivia.py・build_trivia.py で作成。データは src/data/trivia.json）
 * - 第8弾（約3万個）：少ない分野を補う・雑学向け・よく調べられる言葉（日本語版Wikipediaのカテゴリと閲覧数ランキングから、2026-12-10 あなたが決定）。
 *   記事の冒頭の文をそのまま使う（scripts/fetch_more.py・build_more.py で作成。データは src/data/more.json）
 * 第3弾・第4弾・第7弾・第8弾のデータは大きいので、必要なときだけ読み込む（ふだんの起動を軽くするため）。
 */
export async function createSampleData(): Promise<CosmosData> {
  const [vital, vital10k, trivia, more] = await Promise.all([
    import('./data/vital.json').then((m) => m.default as unknown as VitalData),
    import('./data/vital10k.json').then((m) => m.default as unknown as { stars: StarSpec[] }),
    import('./data/trivia.json').then((m) => m.default as unknown as { stars: StarSpec[] }),
    import('./data/more.json').then((m) => m.default as unknown as { stars: StarSpec[] }),
  ]);
  const extraSources: SourceSpec[] = [];
  const base = [
    ...STARTER_STARS.map((s) => ({ ...s, statements: [...s.statements, ...(STARTER_TRIVIA[s.key] ?? [])] })),
    ...STARTER_STARS_2,
  ].map((s) => {
    const extra = vital.extra[s.key];
    if (!extra) return s;
    // 星の出典と別の記事なら、その記事を出典として登録する
    const sourceKey = extra.wp === s.wp ? `wp-${s.key}` : `wpx-${s.key}`;
    if (extra.wp !== s.wp) {
      extraSources.push({ key: sourceKey, type: 'web', title: `Wikipedia：${extra.wp}`, url: `https://ja.wikipedia.org/wiki/${encodeURIComponent(extra.wp)}` });
    }
    const have = new Set(s.statements.map((x) => x.text));
    const add = extra.statements.filter((x) => !have.has(x.text)).map((x) => ({ text: x.text, sources: [sourceKey] }));
    return { ...s, statements: [...s.statements, ...add] };
  });
  return buildDataset({
    origin: 'starter',
    createdAt: '2026-11-13T00:00:00.000Z',
    sources: extraSources,
    stars: [...base, ...vital.stars, ...vital10k.stars, ...trivia.stars, ...more.stars],
    relations: [...STARTER_RELATIONS, ...STARTER_RELATIONS_2],
  });
}
