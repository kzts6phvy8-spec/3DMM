"""初期セットの星に「名前の由来」の文を足す（2026-12-03、あなたが決定：面白い由来・外来語の語源だけ、見出し付き）。

使い方：
  python3 scripts/add_name_origin.py <選んだ文.json> <版の名前> <作業用フォルダ>
    選んだ文.json：{ "Wikipediaの記事名（星の wp）": "選んだ文" }（記事の本文の文のまま）
                   ウィクショナリーの語源を使うときは { "記事名": { "text": "文", "wkt": "ウィクショナリーの見出し語" } }（出典はウィクショナリー）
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
import urllib.parse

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
# 記事の書式の読み違いで、言葉の代わりに言語の記号だけが残った文（例：「アングル人の土地」を意味する「en」）
GARBLED = re.compile(r'[「"“”]\s*(en|la|grc|fr|de|it|es|ar|sa|ru|pt|nl|el|he|fa|tr|zh|ko|hi|ain|haw|mi|sw|ja|pl|sv|fi|hu|cs|ga|cy|non|ang|got|egy|akk|sux|ota|nah|qu)\s*[」"“”]')

CITE = re.compile(r'\[\d+\]')


def clean(text):
    """記事の文に残った注の番号（[1]）を消し、リンク以外の角かっこを全角にする（[完璧な] が [[リンク]] と混ざって崩れるため）"""
    parts = re.split(r'(\[\[[^\[\]]+\]\])', text)
    return ''.join(p if p.startswith('[[') and p.endswith(']]') else CITE.sub('', p).replace('[', '［').replace(']', '］') for p in parts)


def link_sentence(linker, sent, self_names):
    sent = CITE.sub('', sent).replace('[', '［').replace(']', '］')
    return unlink_in_titles(unlink_broken(linker.link(sent, self_names)))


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

    wkt = {wp: v['wkt'] for wp, v in picked.items() if isinstance(v, dict)}
    picked = {wp: (v['text'] if isinstance(v, dict) else v) for wp, v in picked.items()}
    picked = {wp: t for wp, t in picked.items() if not GARBLED.search(t)}
    used_sources = []
    missing = [wp for wp in picked if wp not in by_wp]
    # 選んだ星と、崩れた文が入っている星（崩れた文は外す）
    targets = [wp for wp in by_wp if wp in picked or any(GARBLED.search(st['text']) or clean(st['text']) != st['text'] for st in by_wp[wp]['statements'][1:])]
    entries = []
    for wp in targets:
        s, sent = by_wp[wp], picked.get(wp)
        if sent and any(st.get('topic') == TOPIC for st in s['statements']):
            sent = None
        self_names = sorted({s['title'], s['wp'], split_qualifier(s['wp'])[0], *s['aliases']}, key=len, reverse=True)
        old = [st['text'] for st in s['statements']]
        old_topics = [st.get('topic', '') for st in s['statements']]
        # 同じ文が説明にあれば外す（1文目＝概要の文は外さない）
        plain_sent = sent and CITE.sub('', sent).replace('[', '［').replace(']', '］')
        keep = [i for i, t in enumerate(old) if i == 0 or (LINK.sub(r'\1', clean(t)) != plain_sent and not GARBLED.search(t))]
        new = [old[0]] + [clean(old[i]) for i in keep[1:]] + ([link_sentence(linker, sent, self_names)] if sent else [])
        topics = [old_topics[i] for i in keep] + ([TOPIC] if sent else [])
        old_src = [st.get('sources') for st in s['statements']]
        srcs = [old_src[i] for i in keep] + ([[f"wkt-{s['key']}"] if sent and wp in wkt else None] if sent else [])
        if new == old and topics == old_topics:
            continue
        entry = {'star': s['key'], 'old': old, 'new': new, 'newTopics': topics, 'oldSummary': s['summary'], 'newSummary': s['summary']}
        if any(srcs):
            entry['newSources'] = srcs
        entries.append(entry)
        if sent and wp in wkt:
            s['wkt'] = wkt[wp]
            used_sources.append({'key': f"wkt-{s['key']}", 'title': f'ウィクショナリー：{wkt[wp]}', 'url': 'https://ja.wiktionary.org/wiki/' + urllib.parse.quote(wkt[wp], safe='')})
        s['statements'] = [{'text': t, **({'topic': tp} if tp else {}), **({'sources': sr} if sr else {})} for t, tp, sr in zip(new, topics, srcs)]
        done.add(s['key'])

    out = f'{ROOT}/src/data/refresh/{version}.json'
    if os.path.exists(out):
        raise SystemExit(f'{out} はもうあります。別の版の名前にしてください')
    json.dump({'version': version, **({'sources': used_sources} if used_sources else {}), 'stars': entries}, open(out, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    for p in SETS:
        json.dump(data[p], open(f'{ROOT}/{p}', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    json.dump({'stars': sorted(done)}, open(curated_path, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print(f'変えた星 {len(entries)}（名前の由来 {sum(TOPIC in e["newTopics"] for e in entries)}）、見つからない記事 {missing}', file=sys.stderr)


if __name__ == '__main__':
    main()
