"""初期セット第8弾（2026-12-10 あなたが決定：少ない分野を補う・雑学向け・よく調べられる言葉を、ある分だけ足す）の材料を集める。
Wikipediaの API が使えない（429）ので、ふつうの記事のページ・カテゴリのページを1秒に1回ほど読む。途中で止まっても続きから取る。

使い方（作業用のフォルダで動かす。starter-specs.json は scripts/dump_starter_names.ts で作る）：
  1) python3 scripts/fetch_more.py cats <作業用フォルダ>
       MORE_CATS のカテゴリ（と2段下までの小分類）の記事名を集める → members.json（カテゴリ → 記事名）
  2) python3 scripts/fetch_more.py views <作業用フォルダ> <pv-*.json ...>
       閲覧数ランキング（wikimedia.org の pageviews top）から記事名を取る → views.json
  3) python3 scripts/fetch_more.py articles <作業用フォルダ>
       1)2)の記事のうち、既にある星でないものの冒頭を取る → articles.jsonl（1行1記事。続きから取る）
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
from fetch_trivia_cats import existing_names  # noqa: E402

UA = {"User-Agent": "KnowledgeCosmosDev/0.1 (starter-set builder)"}
BASE = "https://ja.wikipedia.org/wiki/"

# カテゴリ → (アプリの分野, 星の種類)。小分類も2段下まで集める
MORE_CATS = {
    # 少ない分野
    "心理学の理論": ("心理学", "concept"), "認知バイアス": ("心理学", "concept"), "社会心理学": ("心理学", "concept"),
    "心理学の実験": ("心理学", "event"), "精神障害": ("医学", "concept"), "錯視": ("心理学", "concept"),
    "経済学の理論": ("経済学", "concept"), "経済学の用語": ("経済学", "term"), "金融": ("経済学", "concept"),
    "マーケティング": ("経済学", "concept"), "経済危機": ("経済学", "event"), "通貨": ("経済学", "other"),
    "症候群": ("医学", "concept"), "感染症": ("医学", "concept"), "医薬品": ("医学", "other"), "人体": ("医学", "other"),
    "数学の定理": ("数学", "concept"), "数学の未解決問題": ("数学", "concept"), "数学に関する記事": ("数学", "concept"),
    "パラドックス": ("哲学", "concept"), "思考実験": ("哲学", "concept"), "哲学の概念": ("哲学", "concept"), "論理学": ("哲学", "concept"),
    "天文現象": ("天文学", "event"), "恒星": ("天文学", "other"), "星雲": ("天文学", "other"), "彗星": ("天文学", "other"),
    "太陽系": ("天文学", "other"), "宇宙探査機": ("天文学", "other"),
    "物理法則": ("物理学", "concept"), "物理現象": ("物理学", "concept"), "物理定数": ("物理学", "concept"),
    "化学反応": ("化学", "concept"), "毒": ("化学", "other"), "鉱物": ("地球科学", "other"), "岩石": ("地球科学", "other"),
    "気象現象": ("地球科学", "event"), "火山": ("地球科学", "place"), "地形": ("地球科学", "concept"),
    "映画用語": ("映画", "term"), "映画の技法": ("映画", "concept"), "法学": ("法", "concept"), "法格言": ("法", "term"),
    # 雑学・クイズ向け
    "哺乳類": ("生物学", "other"), "鳥類": ("生物学", "other"), "魚類": ("生物学", "other"), "昆虫": ("生物学", "other"),
    "爬虫類": ("生物学", "other"), "両生類": ("生物学", "other"), "絶滅動物": ("生物学", "other"), "深海生物": ("生物学", "other"),
    "花": ("生物学", "other"), "樹木": ("生物学", "other"), "キノコ": ("生物学", "other"), "食虫植物": ("生物学", "other"),
    "世界遺産": ("地理", "place"), "日本の山": ("地理", "place"), "日本の湖": ("地理", "place"), "日本の島": ("地理", "place"),
    "日本の滝": ("地理", "place"), "日本の名所": ("地理", "place"), "日本三景": ("地理", "place"),
    "日本の事件": ("歴史", "event"), "日本の戦い": ("歴史", "event"), "古代文明": ("歴史", "concept"), "未解決事件": ("歴史", "event"),
    "都市伝説": ("社会", "concept"), "インターネット・ミーム": ("社会", "concept"), "迷信": ("社会", "concept"),
    "発明": ("技術", "other"), "道具": ("技術", "other"), "乗り物": ("技術", "other"), "暗号": ("技術", "concept"),
    "菓子": ("食", "other"), "パン": ("食", "other"), "チーズ": ("食", "other"), "飲料": ("食", "other"), "世界の料理": ("食", "other"),
    "四字熟語": ("言語", "term"), "言葉遊び": ("言語", "concept"), "日本語の語彙": ("言語", "term"),
    "ボードゲーム": ("娯楽", "other"), "伝統的な遊び": ("娯楽", "other"), "スポーツ競技": ("娯楽", "concept"), "マジック (奇術)": ("娯楽", "concept"),
    "ギリシア神話の神": ("宗教", "person"), "北欧神話": ("宗教", "concept"), "仏教用語": ("宗教", "term"), "伝説の生物": ("宗教", "other"),
    "二十四節気": ("暦と時間", "concept"), "雑節": ("暦と時間", "concept"),
    "美術の技法": ("芸術", "concept"), "美術様式": ("芸術", "concept"), "建築様式": ("建築", "concept"), "日本の神社": ("建築", "place"),
    "音楽ジャンル": ("音楽", "concept"), "音楽理論": ("音楽", "concept"),
}
# 1つのカテゴリ（小分類を含む）から集める記事の上限。組み立てのとき、さらに分野ごとに選ぶ
PER_ROOT = 700


def get(url, tries=8):
    wait = 20
    for _ in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                return r.read().decode("utf-8")
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            time.sleep(wait)
            wait = min(wait * 2, 600)
        except Exception:
            time.sleep(wait)
            wait = min(wait * 2, 600)
    raise RuntimeError("取れない: " + url)


def section(page, sid):
    m = re.search(rf'<div id="{sid}"(.*?)(?=<div id="mw-(?:pages|subcategories|category-media)"|<div class="printfooter"|$)', page, re.S)
    return m.group(1) if m else ""


def category(name):
    """カテゴリのページ（200件ずつ）を順に読み、(記事名, 小分類名) を返す"""
    pages, subs = [], []
    url = BASE + urllib.parse.quote("Category:" + name.replace(" ", "_"))
    seen = set()
    while url and url not in seen:
        seen.add(url)
        page = get(url)
        time.sleep(1)
        if page is None:
            break
        p = section(page, "mw-pages")
        pages += [html.unescape(t) for t in re.findall(r'<li><a href="/wiki/[^"]+" title="([^"]+)"', p)]
        s = section(page, "mw-subcategories")
        subs += [html.unescape(t).removeprefix("Category:") for t in re.findall(r'<a href="/wiki/Category:[^"]+" title="(Category:[^"]+)"', s)]
        nxt = re.search(r'<a href="(/w/index\.php\?title=Category:[^"]+pagefrom=[^"]+)"[^>]*>次のページ', p)
        url = "https://ja.wikipedia.org" + html.unescape(nxt.group(1)) if nxt and len(pages) < PER_ROOT else None
    return pages, subs


def cats(work):
    path = f"{work}/members.json"
    members = json.load(open(path, encoding="utf-8")) if os.path.exists(path) else {}
    for root in MORE_CATS:
        if root in members:
            continue
        got, queue, done = [], [(root, 0)], set()
        while queue and len(got) < PER_ROOT:
            name, depth = queue.pop(0)
            if name in done:
                continue
            done.add(name)
            pages, subs = category(name)
            got += [p for p in pages if p not in got]
            if depth < 2:
                queue += [(s, depth + 1) for s in subs]
        members[root] = got[:PER_ROOT]
        print(f"{root}：{len(members[root])}", file=sys.stderr)
        json.dump(members, open(path, "w", encoding="utf-8"), ensure_ascii=False)


SKIP_VIEW = re.compile(r"^(メインページ|特別:|Wikipedia:|ファイル:|Help:|Portal:|プロジェクト:|Template:|Category:)|一覧|^\d+年$|^\d+月\d+日$")


def views(work, files):
    seen, out = set(), []
    for f in files:
        for it in json.load(open(f, encoding="utf-8"))["items"][0]["articles"]:
            t = it["article"].replace("_", " ")
            if t in seen or SKIP_VIEW.search(t):
                continue
            seen.add(t)
            out.append(t)
    json.dump(out, open(f"{work}/views.json", "w", encoding="utf-8"), ensure_ascii=False)
    print(f"閲覧数ランキング：{len(out)}", file=sys.stderr)


def lead(page):
    """記事の本文の、最初の見出しより前の段落"""
    body = page.split('class="mw-content-ltr mw-parser-output"', 1)[-1]
    body = re.split(r'<div class="mw-heading|<h2', body, maxsplit=1)[0]
    paras = []
    for p in re.findall(r"<p[^>]*>(.*?)</p>", body, re.S):
        p = re.sub(r"<(sup|style)[^>]*>.*?</\1>", "", p, flags=re.S)
        t = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", p))).strip()
        if t:
            paras.append(t)
    return "\n".join(paras)


def articles(work):
    existing = existing_names(work)
    want = []
    members = json.load(open(f"{work}/members.json", encoding="utf-8"))
    for pages in members.values():
        want += pages
    if os.path.exists(f"{work}/views.json"):
        want += json.load(open(f"{work}/views.json", encoding="utf-8"))
    path = f"{work}/articles.jsonl"
    done = set()
    if os.path.exists(path):
        for line in open(path, encoding="utf-8"):
            done.add(json.loads(line)["q"])
    todo, seen = [], set()
    for t in want:
        if t in seen or t in done or t in existing or ":" in t or "一覧" in t:
            continue
        seen.add(t)
        todo.append(t)
    print(f"取る記事：{len(todo)}（取得済み {len(done)}）", file=sys.stderr)
    out = open(path, "a", encoding="utf-8")
    for n, t in enumerate(todo):
        page = get(BASE + urllib.parse.quote(t.replace(" ", "_")))
        time.sleep(1)
        if page is None:
            rec = {"q": t, "missing": True}
        else:
            m = re.search(r'"wgPageName":"((?:[^"\\]|\\.)*)"', page)
            cats_m = re.search(r'"wgCategories":(\[.*?\])', page)
            categories = json.loads(cats_m.group(1)) if cats_m else []
            rec = {
                "q": t,
                "missing": False,
                "title": json.loads('"' + m.group(1) + '"').replace("_", " ") if m else t,
                "disambig": any("曖昧さ回避" in c for c in categories),
                "categories": categories[:40],
                "extract": lead(page)[:1500],
            }
        out.write(json.dumps(rec, ensure_ascii=False) + "\n")
        out.flush()
        if n % 200 == 0:
            print(n, t, file=sys.stderr)


if __name__ == "__main__":
    cmd, work = sys.argv[1], sys.argv[2]
    {"cats": lambda: cats(work), "views": lambda: views(work, sys.argv[3:]), "articles": lambda: articles(work)}[cmd]()
