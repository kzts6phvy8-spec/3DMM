"""説明文の選び直し（体験の種。docs/ux/01-strategy.md 1-0-1 の C）のために、初期セット（第3・4・7弾）の星の Wikipedia 記事の本文を取り寄せる。

使い方：
  python3 scripts/fetch_articles.py <作業用フォルダ>
    → <作業用フォルダ>/bodies.json：{ "記事名（星の wp）": ["本文の文", ...] }
  途中で止まっても、もう一度動かすと続きから取る。

- 記事の元の書式（wikitext）を20記事ずつまとめて取り、scripts/wikitext_plain.py で文章に直して、build_vital.sentences で文に切る
  （1記事ずつ取る方法より速い。試作の34文がこの方法でも同じ形で取れることを確かめた）
- すでに選び直した星（src/data/curated.json）は取らない
"""
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_vital import sentences  # noqa: E402
from wikitext_plain import to_plain  # noqa: E402
from wp_fetch import api  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SETS = ['src/data/vital.json', 'src/data/vital10k.json', 'src/data/trivia.json']


def main():
    work = sys.argv[1]
    cp = f'{ROOT}/src/data/curated.json'
    curated = set(json.load(open(cp, encoding='utf-8'))['stars']) if os.path.exists(cp) else set()
    titles = []
    for p in SETS:
        for s in json.load(open(f'{ROOT}/{p}', encoding='utf-8'))['stars']:
            if s.get('wp') and s['key'] not in curated and s['wp'] not in titles:
                titles.append(s['wp'])
    path = f'{work}/bodies.json'
    out = json.load(open(path, encoding='utf-8')) if os.path.exists(path) else {}
    todo = [t for t in titles if t not in out]
    print('記事', len(titles), '残り', len(todo), file=sys.stderr, flush=True)
    for i in range(0, len(todo), 20):
        chunk = todo[i:i + 20]
        d = api({'action': 'query', 'prop': 'revisions', 'rvprop': 'content', 'rvslots': 'main', 'redirects': 1, 'titles': '|'.join(chunk)})
        q = d['query']
        m = {x['from']: x['to'] for x in q.get('normalized', []) + q.get('redirects', [])}
        pages = {p['title']: p for p in q['pages']}
        for t in chunk:
            tgt = t
            for _ in range(3):
                tgt = m.get(tgt, tgt)
            p = pages.get(tgt, {})
            revs = p.get('revisions') or []
            if not revs:
                out[t] = []
                continue
            try:
                text = to_plain(revs[0]['slots']['main']['content'])
            except Exception as e:  # noqa: BLE001  書式が読めない記事は空にして先へ進む
                print('読めない', t, repr(e)[:80], file=sys.stderr, flush=True)
                text = ''
            out[t] = [s for s in sentences(text) if 15 <= len(s) <= 200]
        json.dump(out, open(path, 'w', encoding='utf-8'), ensure_ascii=False)
        print('done', len(out), file=sys.stderr, flush=True)
        time.sleep(3)
    print('finished', file=sys.stderr, flush=True)


if __name__ == '__main__':
    main()
