"""初期セット第8弾（src/data/more.json）を作る。2026-12-10 あなたが決定：少ない分野を補う・雑学向け・よく調べられる言葉を、ある分だけ足す。

使い方：
  python3 scripts/build_more.py <作業用フォルダ> src/data/more.json
  （作業用フォルダには scripts/fetch_more.py が作った members.json・views.json・articles.jsonl と、starter-specs.json がある）

作るもの（第7弾と同じ決まり）：
  - 星：記事名（区別の括弧は「補足」にする）・分野と種類（カテゴリから。fetch_more.py の MORE_CATS）
    閲覧数ランキングから来た記事は、記事のカテゴリの言葉で分野を決める（決められないものは入れない）
  - 記述：記事の冒頭の文を、Wikipediaの文のまま最大3文
  - リンク：文の中に出てくる、ほかの星の名前を [[名前]] にする（第4・7弾と同じ Linker）
  - 入れないもの：既にある星・記事がない・曖昧さ回避・一覧・存命の人物（本人の情報を広めないため）・
    作品・商品・会社・団体・自治体・スポーツのチーム・放送番組（雑学の星として弱いため）
"""
import json
import re
import sys

sys.path.insert(0, __file__.rsplit("/", 1)[0])
from build_trivia import NOT_TRIVIA, CITY, unlink_broken  # noqa: E402
from build_vital import sentences, split_qualifier  # noqa: E402
from build_vital10k import Linker  # noqa: E402
from fetch_more import MORE_CATS  # noqa: E402
from fetch_trivia_cats import existing_names  # noqa: E402

# 記事のカテゴリにこの言葉があれば入れない
SKIP_CAT = re.compile(
    r"存命人物|企業|会社|株式会社|ブランド|商品|団体|政党|球団|クラブ|チーム|テレビ番組|ラジオ番組|番組|楽曲|アルバム|シングル|"
    r"映画作品|アニメ|漫画|ゲーム|小説|テレビドラマ|声優|俳優|歌手|タレント|アイドル|YouTuber|Vtuber|ユーチューバー|"
    r"市町村|日本の市|日本の町|日本の村|駅|学校|大学|高等学校|競走馬|架空の"
)
# 閲覧数ランキングから来た記事の分野：記事のカテゴリにある言葉 → (分野, 種類)。上から順に見る
VIEW_FIELD = [
    (r"年生|年没", None),  # 人物は下で分野を決める
    (r"戦争|戦い|合戦|事件|事故|災害|地震 \(|乱$|の変$", ("歴史", "event")),
    (r"病気|疾患|症候群|感染症|医学|医薬品", ("医学", "concept")),
    (r"心理学|認知バイアス", ("心理学", "concept")),
    (r"経済|金融|通貨", ("経済学", "concept")),
    (r"数学|定理", ("数学", "concept")),
    (r"天文|恒星|惑星|天体", ("天文学", "other")),
    (r"物理", ("物理学", "concept")),
    (r"化学|化合物|元素", ("化学", "other")),
    (r"哺乳類|鳥類|魚類|昆虫|爬虫類|両生類|動物|植物|菌類|生物", ("生物学", "other")),
    (r"料理|食品|菓子|飲料|酒|食材", ("食", "other")),
    (r"神話|宗教|仏教|神道|キリスト教|イスラム", ("宗教", "concept")),
    (r"哲学|思想", ("哲学", "concept")),
    (r"言語|言葉|語彙|ことわざ", ("言語", "term")),
    (r"建築|城|寺院|神社|塔", ("建築", "place")),
    (r"世界遺産|山|川|湖|島|国$|首都", ("地理", "place")),
    (r"法律|法学|憲法", ("法", "concept")),
    (r"音楽|楽器", ("音楽", "concept")),
    (r"美術|絵画|彫刻", ("芸術", "concept")),
    (r"技術|発明|機械|コンピュータ|インターネット", ("技術", "concept")),
    (r"スポーツ|競技|遊び|ゲーム", ("娯楽", "concept")),
    (r"歴史|時代|王朝", ("歴史", "concept")),
    (r"社会|文化|風習", ("社会", "concept")),
]
PERSON_FIELD = [
    (r"画家|彫刻家|美術家", "芸術"), (r"作曲家|音楽家|演奏家", "音楽"), (r"作家|詩人|小説家|歌人|俳人", "言語"),
    (r"哲学者|思想家", "哲学"), (r"物理学者|化学者|数学者|科学者|生物学者|天文学者|医師|発明家", "科学"),
    (r"政治家|首相|大統領|君主|皇帝|天皇|国王", "政治"), (r"武将|武士|大名|軍人", "歴史"), (r"宗教家|僧|聖人", "宗教"),
]


def view_field(categories, first):
    joined = "\n".join(categories)
    if re.search(r"年生|年没", joined):
        for pat, field in PERSON_FIELD:
            if re.search(pat, joined):
                return field, "person"
        return None
    for pat, val in VIEW_FIELD[1:]:
        if any(re.search(pat, c) for c in categories):
            return val
    return None


def main():
    work, out_path = sys.argv[1:3]
    members = json.load(open(f"{work}/members.json", encoding="utf-8"))
    views = json.load(open(f"{work}/views.json", encoding="utf-8"))
    arts = {}
    for line in open(f"{work}/articles.jsonl", encoding="utf-8"):
        a = json.loads(line)
        arts[a["q"]] = a
    existing = existing_names(work)

    skipped = {}

    def skip(why):
        skipped[why] = skipped.get(why, 0) + 1

    chosen, used, seen = [], set(), set()
    per_field = {}
    sources = [(t, MORE_CATS[root]) for root, pages in members.items() if root in MORE_CATS for t in pages] + [(t, None) for t in views]
    for t, fk in sources:
        if t in seen:
            continue
        seen.add(t)
        if ":" in t or "一覧" in t:
            skip("一覧")
            continue
        if t in existing:
            skip("既にある星")
            continue
        a = arts.get(t)
        if not a:
            skip("未取得")
            continue
        if a["missing"] or not a.get("extract"):
            skip("記事なし")
            continue
        if a["disambig"]:
            skip("曖昧さ回避")
            continue
        art = a["title"]
        if art in existing or split_qualifier(art)[0] in existing or "一覧" in art:
            skip("既にある星")
            continue
        if art in used:
            skip("同じ記事")
            continue
        if any(SKIP_CAT.search(c) for c in a.get("categories", [])):
            skip("人物（存命）・作品・団体など")
            continue
        sents = sentences(a["extract"])[:3]
        if not sents:
            skip("文が取れない")
            continue
        if NOT_TRIVIA.search(sents[0]) or CITY.search(re.sub(r"\[\[|\]\]", "", sents[0])):
            skip("作品・商品")
            continue
        if fk is None:
            fk = view_field(a.get("categories", []), sents[0])
            if fk is None:
                skip("分野が決められない（閲覧数ランキング）")
                continue
        used.add(art)
        chosen.append((t, art, fk[0], fk[1], sents))
        per_field[fk[0]] = per_field.get(fk[0], 0) + 1

    terms = set(existing)
    for t, art, *_ in chosen:
        title, qualifier = split_qualifier(art)
        if not qualifier:
            terms.add(title)
    linker = Linker(terms)

    stars = []
    for n, (t, art, field, kind, sents) in enumerate(chosen):
        title, qualifier = split_qualifier(art)
        names = {title, art, t, split_qualifier(t)[0]}
        self_names = sorted(names, key=len, reverse=True)
        stars.append({
            "key": f"m{n}",
            "title": title,
            "qualifier": qualifier,
            "aliases": sorted({x for x in names if x not in (title, art)}),
            "kind": kind,
            "category": field,
            "summary": sents[0],
            "importance": 1,
            "wp": art,
            "statements": [{"text": unlink_broken(linker.link(s, self_names))} for s in sents],
        })
    json.dump({"stars": stars}, open(out_path, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print(f"星 {len(stars)}", file=sys.stderr)
    for k, v in sorted(per_field.items(), key=lambda x: -x[1]):
        print(f"  {k}：{v}", file=sys.stderr)
    for k, v in skipped.items():
        print(f"  外した（{k}）：{v}", file=sys.stderr)


if __name__ == "__main__":
    main()
