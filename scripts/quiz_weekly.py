"""言葉クイズの問題を足す（毎週の自動追加用。2026-12-08 あなたが決定）。手順は docs/process/quiz-weekly.md

使い方：
  1) python3 scripts/quiz_weekly.py fetch <候補.json> <作業フォルダ>
       候補.json：[{"q": 言葉, "cat": 分野}]。分野は今ある分野（quizWords.json の category）から選ぶ
       Wikipediaの記事の冒頭を取り、<作業フォルダ>/fetched.json と、書き直し用の <作業フォルダ>/rewrite.tsv を作る
       すでにクイズにある言葉・外した言葉・初期セットの星（利用者の宇宙にすでにあるので出題されない）は取らない
  2) rewrite.tsv の各行の説明を scripts/quiz_definition_rules.txt に沿って書き直し、
       <作業フォルダ>/defs.tsv に「番号<TAB>説明」または「番号<TAB>-」（出さない）で書く
  3) python3 scripts/quiz_weekly.py add <作業フォルダ>
       説明を確かめて（答えの漏れ・長さ・書き方）、通ったものを quizWords.json と quiz_definitions.json に足す
"""
import html
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_vital import sentences  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORDS = f'{ROOT}/src/data/quizWords.json'
DEFS = f'{ROOT}/scripts/quiz_definitions.json'
SETS = ['src/data/vital.json', 'src/data/vital10k.json', 'src/data/trivia.json']
UA = {'User-Agent': 'KnowledgeCosmosDev/0.1 (quiz builder)'}
DISAMBIG = re.compile(r'"target":\{"wt":"(?:Aimai|Disambig|[^"]*曖昧さ回避)"', re.I)
# 名前の中にあってもヒントにならない、分野を表す言葉
GENERIC = {
    '効果', '現象', '事件', '法則', '問題', '実験', '症候群', '症候', '候群', '戦争', '運動', '定理', '原理', '理論', '料理',
    '主義', '反応', '時代', '文字', '言語', '動物', '植物', '建築', '音楽', '様式', '構造', '技法', '仮説', '錯視', '曲線',
    '誤謬', '計画', '裁判', '地震', '放射', '流体', '状態', '指数', '方式', '星雲', '銀河', '機関', '年代', '図形',
}


def norm(s):
    return re.sub(r'[\s・＝=]', '', s)


def taken():
    """出さない言葉：クイズにある言葉・外した言葉・初期セットの星の名前と別名"""
    out = {norm(w['title']) for w in json.load(open(WORDS, encoding='utf-8'))['words']}
    out |= {norm(k) for k in json.load(open(DEFS, encoding='utf-8'))}
    for p in SETS:
        for s in json.load(open(f'{ROOT}/{p}', encoding='utf-8'))['stars']:
            out.add(norm(s['title']))
            out.update(norm(a) for a in s.get('aliases', []))
    return out


def lead_text(page):
    """記事の最初の見出しより前の段落の文章"""
    head = re.split(r'<h2', page, maxsplit=1)[0]
    paras = []
    for p in re.findall(r'<p[^>]*>(.*?)</p>', head, re.S):
        p = re.sub(r'<(sup|style|span class="mw-ref)[^>]*>.*?</\1>', '', p, flags=re.S)
        t = re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', '', p))).strip()
        if t:
            paras.append(t)
    return '\n'.join(paras)


def fetch(cands_path, work):
    os.makedirs(work, exist_ok=True)
    cands = json.load(open(cands_path, encoding='utf-8'))
    cats = {w['category'] for w in json.load(open(WORDS, encoding='utf-8'))['words']}
    skip = taken()
    out, rows, seen = [], [], set()
    for c in cands:
        q, cat = c['q'], c['cat']
        why = None
        if cat not in cats:
            why = f'分野「{cat}」がない'
        elif norm(q) in skip or norm(q) in seen:
            why = 'すでにある（クイズ・外した言葉・初期セット）'
        if why:
            print(f'  外す {q}：{why}', file=sys.stderr)
            continue
        seen.add(norm(q))
        url = 'https://ja.wikipedia.org/wiki/' + urllib.parse.quote(q.replace(' ', '_'))
        page = None
        for attempt in range(4):
            try:
                with urllib.request.urlopen(urllib.request.Request(url + '?action=render', headers=UA), timeout=30) as r:
                    page = r.read().decode('utf-8')
                break
            except urllib.error.HTTPError as e:
                if e.code == 404:
                    break
                time.sleep(20 * (attempt + 1))
            except Exception:
                time.sleep(20 * (attempt + 1))
        time.sleep(1)
        if page is None:
            print(f'  外す {q}：記事が取れない', file=sys.stderr)
            continue
        if DISAMBIG.search(page):
            print(f'  外す {q}：曖昧さ回避のページ', file=sys.stderr)
            continue
        text = lead_text(page)
        sents = sentences(text)
        # 別の話題の記事に転送されたもの・説明が取れないものは外す
        if not sents or norm(q) not in norm(text):
            print(f'  外す {q}：冒頭に言葉がない・文が取れない', file=sys.stderr)
            continue
        i = len(out)
        out.append({'q': q, 'cat': cat, 'url': url, 'sentences': sents[:3], 'text': ' '.join(sents[:6])[:600]})
        rows.append(f'{i}\t{q}\t{cat}\t{out[-1]["text"]}')
    json.dump(out, open(f'{work}/fetched.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    open(f'{work}/rewrite.tsv', 'w', encoding='utf-8').write('\n'.join(rows) + '\n')
    print(f'{len(out)}語を取りました → {work}/rewrite.tsv', file=sys.stderr)


def problems(title, d):
    """説明の問題点（答えの漏れ・長さ・書き方）。訳語による漏れは機械では分からないので、書き直す人が見る"""
    p = []
    t = norm(title)
    for k in range(len(t) - 1):
        g = t[k:k + 2]
        if re.fullmatch(r'[一-龥々]{2}', g) and g not in GENERIC and g in d:
            p.append(f'漏れ「{g}」')
    for tok in re.findall(r'[ァ-ヴー]{3,}', title):
        if any(tok[k:k + 3] in d for k in range(len(tok) - 2)):
            p.append(f'漏れ「{tok}」')
    if re.search(r'[〇○]{2}', d):
        p.append('伏せ字')
    if re.search(r'です|ます。|とも呼ばれ|のことである', d):
        p.append('書き方')
    if not (25 <= len(d) <= 62):
        p.append(f'長さ{len(d)}')
    if not d.endswith('。'):
        p.append('「。」で終わらない')
    return p


def add(work):
    fetched = json.load(open(f'{work}/fetched.json', encoding='utf-8'))
    data = json.load(open(WORDS, encoding='utf-8'))
    defs = json.load(open(DEFS, encoding='utf-8'))
    skip = taken()
    added = 0
    for line in open(f'{work}/defs.tsv', encoding='utf-8'):
        if not line.strip():
            continue
        i, _, d = line.rstrip('\n').partition('\t')
        w = fetched[int(i)]
        d = d.strip()
        if norm(w['q']) in skip:
            continue
        if d in ('', '-'):
            defs[w['q']] = None
            print(f'  出さない {w["q"]}', file=sys.stderr)
            continue
        p = problems(w['q'], d)
        if p:
            print(f'  ×直す {w["q"]}：{"、".join(p)}｜{d}', file=sys.stderr)
            continue
        defs[w['q']] = d
        data['words'].append({
            'title': w['q'], 'category': w['cat'], 'definition': d,
            'summary': w['sentences'][0], 'sentences': w['sentences'],
            'articleTitle': w['q'], 'url': w['url'],
        })
        skip.add(norm(w['q']))
        added += 1
    json.dump(data, open(WORDS, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    json.dump(defs, open(DEFS, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(f'{added}語を足しました（全部で{len(data["words"])}語）', file=sys.stderr)


if __name__ == '__main__':
    cmd = sys.argv[1] if len(sys.argv) > 1 else ''
    if cmd == 'fetch':
        fetch(sys.argv[2], sys.argv[3])
    elif cmd == 'add':
        add(sys.argv[2])
    else:
        print(__doc__)
