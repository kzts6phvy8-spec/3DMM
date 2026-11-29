"""初期セットの説明文を「体験の種」になる文に選び直す（2026-11-29、あなたが決定。docs/ux/01-strategy.md 1-0-1 の C）。

使い方：
  python3 scripts/curate_statements.py <選んだ文.json> <版の名前> <作業用フォルダ>
    選んだ文.json：{ "Wikipediaの記事名（星の wp）": ["選んだ文", "選んだ文"], ... }
      文は、その記事の本文の文のまま（build_vital.sentences で切った形）
    版の名前：例 2026-11-c1（src/data/refresh/<版の名前>.json として書く。各端末に1回だけ反映される）
    作業用フォルダ：starter-specs.json があるフォルダ（リンクを付ける名前に使う。scripts/dump_starter_names.ts で作る）

すること：
  - 星の説明（記述）を [1文目（今のまま）, 選んだ文…] にする。概要（1文目）は変えない
  - 選んだ文には、ほかの星の名前に [[リンク]] を付ける（第4弾と同じ Linker と、ひらがなの決まり）。作品名（『』の中）には付けない。
    補足付きの第7弾の星の名前は、補足なしではリンクにしない（「ところ」→ころ（麺類）のような間違いを防ぐ）
  - 元データ（vital.json・vital10k.json・trivia.json）を書き換え、端末用の差し替え一覧（src/data/refresh/<版>.json）を作る
  - 選び直した星の一覧を src/data/curated.json に足す（Wikipediaの文の作り直し refresh_starter.py は、この星を差し替えない）
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_trivia import unlink_broken  # noqa: E402
from build_vital import split_qualifier  # noqa: E402
from build_vital10k import Linker  # noqa: E402
from fetch_trivia_cats import existing_names  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SETS = ['src/data/vital.json', 'src/data/vital10k.json', 'src/data/trivia.json']


def unlink_in_titles(text):
    """作品名（『』の中）の言葉にはリンクを付けない（『民衆を導く[[自由]]の[[女神]]』のようにならないように）"""
    return re.sub(r'『[^』]*』', lambda m: re.sub(r'\[\[([^\]]+)\]\]', r'\1', m.group(0)), text)


def main():
    picked_path, version, work = sys.argv[1:4]
    picked = json.load(open(picked_path, encoding='utf-8'))
    data = {p: json.load(open(f'{ROOT}/{p}', encoding='utf-8')) for p in SETS}

    # リンクを付けられる名前：第1〜4弾の名前と、第7弾の補足なしの星の名前・別名
    terms = existing_names(work)
    for s in data['src/data/trivia.json']['stars']:
        if not s['qualifier']:
            terms.add(s['title'])
            terms.update(s['aliases'])
    linker = Linker(terms)

    by_wp = {}
    for p in SETS:
        for s in data[p]['stars']:
            by_wp.setdefault(s['wp'], s)

    curated_path = f'{ROOT}/src/data/curated.json'
    curated = json.load(open(curated_path, encoding='utf-8')) if os.path.exists(curated_path) else {'stars': []}
    done = set(curated['stars'])

    entries, missing = [], []
    for wp, sents in picked.items():
        s = by_wp.get(wp)
        if not s:
            missing.append(wp)
            continue
        self_names = sorted({s['title'], s['wp'], split_qualifier(s['wp'])[0], *s['aliases']}, key=len, reverse=True)
        old = [st['text'] for st in s['statements']]
        new = old[:1] + [unlink_in_titles(unlink_broken(linker.link(t, self_names))) for t in sents]
        if new == old:
            continue
        entries.append({'star': s['key'], 'old': old, 'new': new, 'oldSummary': s['summary'], 'newSummary': s['summary']})
        s['statements'] = [{'text': t} for t in new]
        done.add(s['key'])

    out = f'{ROOT}/src/data/refresh/{version}.json'
    if os.path.exists(out):
        raise SystemExit(f'{out} はもうあります。別の版の名前にしてください')
    os.makedirs(os.path.dirname(out), exist_ok=True)
    json.dump({'version': version, 'stars': entries}, open(out, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    for p in SETS:
        json.dump(data[p], open(f'{ROOT}/{p}', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    json.dump({'stars': sorted(done)}, open(curated_path, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print(f'選び直した星 {len(entries)}、見つからない記事 {missing}', file=sys.stderr)


if __name__ == '__main__':
    main()
