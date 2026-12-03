"""初期セットの星に「名前の由来」の文を足す（2026-12-03、あなたが決定：面白い由来・外来語の語源だけ、見出し付き）。

使い方：
  python3 scripts/add_name_origin.py <選んだ文.json> <版の名前> <作業用フォルダ>
    選んだ文.json：{ "Wikipediaの記事名（星の wp）": "選んだ文" }（記事の本文の文のまま）
    版の名前：例 2026-12-e1（src/data/refresh/<版の名前>.json として書く。各端末に1回だけ反映される）
    作業用フォルダ：starter-specs.json があるフォルダ（scripts/dump_starter_names.ts で作る）

すること：
  - 星の説明（記述）の最後に、話題「名前の由来」の文を1つ足す（星の画面では「名前の由来」の見出しの下に出る）
  - 同じ文がすでに説明にあれば、そちらは外して「名前の由来」に移す
  - リンクの付け方は curate_statements.py と同じ
  - 元データ・差し替え一覧（話題つき）・src/data/curated.json（Wikipediaの文の作り直しで戻さない星）を書く
選ぶ基準は scripts/name_origin_rules.txt
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_trivia import unlink_broken  # noqa: E402
from build_vital import split_qualifier  # noqa: E402
from build_vital10k import Linker  # noqa: E402
from curate_statements import unlink_in_titles  # noqa: E402
from fetch_trivia_cats import existing_names  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SETS = ['src/data/vital.json', 'src/data/vital10k.json', 'src/data/trivia.json']
TOPIC = '名前の由来'
LINK = re.compile(r'\[\[([^\]（]+)(?:（[^\]]*）)?\]\]')


def main():
    picked_path, version, work = sys.argv[1:4]
    picked = json.load(open(picked_path, encoding='utf-8'))
    data = {p: json.load(open(f'{ROOT}/{p}', encoding='utf-8')) for p in SETS}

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
    curated = json.load(open(curated_path, encoding='utf-8'))
    done = set(curated['stars'])

    entries, missing = [], []
    for wp, sent in picked.items():
        s = by_wp.get(wp)
        if not s:
            missing.append(wp)
            continue
        if any(st.get('topic') == TOPIC for st in s['statements']):
            continue
        self_names = sorted({s['title'], s['wp'], split_qualifier(s['wp'])[0], *s['aliases']}, key=len, reverse=True)
        old = [st['text'] for st in s['statements']]
        old_topics = [st.get('topic', '') for st in s['statements']]
        # 同じ文が説明にあれば外す（1文目＝概要の文は外さない）
        keep = [i for i, t in enumerate(old) if i == 0 or LINK.sub(r'\1', t) != sent]
        new = [old[i] for i in keep] + [unlink_in_titles(unlink_broken(linker.link(sent, self_names)))]
        topics = [old_topics[i] for i in keep] + [TOPIC]
        entries.append({'star': s['key'], 'old': old, 'new': new, 'newTopics': topics, 'oldSummary': s['summary'], 'newSummary': s['summary']})
        s['statements'] = [{'text': t, **({'topic': tp} if tp else {})} for t, tp in zip(new, topics)]
        done.add(s['key'])

    out = f'{ROOT}/src/data/refresh/{version}.json'
    if os.path.exists(out):
        raise SystemExit(f'{out} はもうあります。別の版の名前にしてください')
    json.dump({'version': version, 'stars': entries}, open(out, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    for p in SETS:
        json.dump(data[p], open(f'{ROOT}/{p}', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    json.dump({'stars': sorted(done)}, open(curated_path, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print(f'名前の由来を足した星 {len(entries)}、見つからない記事 {missing}', file=sys.stderr)


if __name__ == '__main__':
    main()
