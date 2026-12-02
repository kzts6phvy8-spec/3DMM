"""説明文の選び直し（体験の種）：記事の本文の文から、星ごとに候補を数個まで自動で絞る。最後に選ぶのは Claude Code（作業役）。

使い方：
  python3 scripts/pick_candidates.py <作業用フォルダ> [1つの星の候補の数（既定4）]
    入力：<作業用フォルダ>/bodies.json（scripts/fetch_articles.py が作る）、starter-specs.json（scripts/dump_starter_names.ts）
    出力：<作業用フォルダ>/cands.json：{ "記事名": {"key", "title", "category", "first", "cands": [文, ...]} }

点の付け方（意見で決めた目安。docs/ux/01-strategy.md 1-0-1 の「体験の種」）：
  + ほかの分野の星の名前が出てくる（分野が違う星1つにつき）
  + 作品名（『』）や言葉の引用（「」）がある
  + 逸話・由来・影響・描写を表す言い方がある
  − 前の文がないと意味が通じない書き出し（これ・この・その・彼・同年・翌年・しかし など）
  − 年月日・数字だけが多い文、一覧・文献のような文
  記事の最初の1文（今の説明の1文目と同じもの）は候補にしない
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_vital10k import Linker  # noqa: E402
from fetch_trivia_cats import existing_names  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SETS = ['src/data/vital.json', 'src/data/vital10k.json', 'src/data/trivia.json']
# 分野の違いとして数えない、ありふれた名前（国・時代の大まかな名前・月など）
WEAK = set('日本 フランス イギリス ドイツ ヨーロッパ アメリカ合衆国 イタリア 中国 ロシア スペイン 歴史 国家 政治 社会 文化 存在 時間 名前 研究 世界 人間 王 女性 男性 都市 首都 英語 日本語 言語 地域 自然 科学 芸術 宗教 経済 戦争 大学 会社 企業'.split())
MONTH = re.compile(r'^\d{1,2}月$')
STORY = re.compile(r'逸話|と言われ|といわれ|とされる|由来|きっかけ|影響を与え|影響を受け|描いた|描かれ|作曲|ちなんで|初めて|最初の|と呼ばれ|発見|愛した|好んだ|嫌った|生涯|名付け|語源|もとにな|のモデル|題材')
DEPENDENT = re.compile(r'^(これ|それ|この|その|あの|彼|彼女|同年|翌年|翌|同時に|しかし|だが|また|さらに|そして|一方|ただし|なお|そこで|こうして|この年|当時|以後|その後|後に|のち)')
NOISY = re.compile(r'^[\d年月日〜\-–、。・ ]+$|ISBN|閲覧|出版社|訳、|編、|^『[^』]+』[^。]{0,20}、\d{4}年')


def main():
    work = sys.argv[1]
    per = int(sys.argv[2]) if len(sys.argv) > 2 else 4
    bodies = json.load(open(f'{work}/bodies.json', encoding='utf-8'))
    stars, category = {}, {}
    for p in SETS:
        for s in json.load(open(f'{ROOT}/{p}', encoding='utf-8'))['stars']:
            stars.setdefault(s['wp'], s)
            category.setdefault(s['title'], s['category'])
    linker = Linker(existing_names(work) | set(category))
    out = {}
    for wp, sents in bodies.items():
        s = stars.get(wp)
        if not s or not sents:
            continue
        first = re.sub(r'\[\[([^\]（]+)(?:（[^\]]*）)?\]\]', r'\1', s['statements'][0]['text'])
        scored = []
        for t in sents:
            if t == first or t in scored or NOISY.search(t) or len(t) < 20:
                continue
            names = re.findall(r'\[\[([^\]]+)\]\]', linker.link(t, [s['title']], limit=8))
            fields = {category.get(n) for n in names if n not in WEAK and not MONTH.match(n) and category.get(n) and category.get(n) != s['category']}
            score = 2 * len(fields)
            score += 1 if '『' in t else 0
            score += 1 if '「' in t else 0
            score += 1 if STORY.search(t) else 0
            score -= 3 if DEPENDENT.search(t) else 0
            score -= 1 if len(re.findall(r'\d', t)) > 12 else 0
            if score >= 2:
                scored.append((score, t))
        scored.sort(key=lambda x: -x[0])
        if scored:
            out[wp] = {'key': s['key'], 'title': s['title'], 'category': s['category'], 'first': first, 'cands': [t for _, t in scored[:per]]}
    json.dump(out, open(f'{work}/cands.json', 'w', encoding='utf-8'), ensure_ascii=False)
    n = sum(len(v['cands']) for v in out.values())
    print(f'候補のある星 {len(out)} / 記事 {len(bodies)}、候補の文 {n}', file=sys.stderr)


if __name__ == '__main__':
    main()
