"""Wikipedia の記事の元の書式（wikitext）を、文章（記事の本文の文）に直す。
説明文の選び直し（scripts/fetch_articles.py・curate_statements.py）で使う。

- 出典の注（<ref>）・コメント・画像・カテゴリは消す
- 書式の部品（テンプレート）は、名前を文の中に出すもの（仮リンク・lang など）は中の言葉を残し、ほかは消す
- 太字などの記号を消す
"""
import re

import mwparserfromhell as mw

# 中の言葉を文に残す書式（最初の引数を残す）
KEEP_FIRST = {'仮リンク', 'ill2', 'lang', '読み仮名', '読み仮名_ruby不使用', 'ruby', 'nowrap', 'smaller', 'small', '要出典範囲', 'en', 'fr', 'de', 'it', 'la'}


def to_plain(wikitext: str) -> str:
    wt = re.sub(r'<ref[^>/]*/>', '', wikitext)
    wt = re.sub(r'<ref[^>]*>.*?</ref>', '', wt, flags=re.S)
    wt = re.sub(r'<!--.*?-->', '', wt, flags=re.S)
    code = mw.parse(wt)
    for t in code.filter_templates(recursive=False):
        name = str(t.name).strip()
        try:
            if name.lower() in KEEP_FIRST or name in KEEP_FIRST:
                pos = [p for p in t.params if not p.showkey]
                # {{lang|en|onyx}} は1つ目が言語の記号なので、2つ目（言葉）を残す（「en」だけが残っていた）
                first = pos[1] if name.lower() == 'lang' and len(pos) > 1 else (pos[0] if pos else None)
                code.replace(t, str(first.value).strip() if first else '')
            else:
                code.remove(t)
        except ValueError:
            pass
    for link in code.filter_wikilinks():
        if str(link.title).split(':')[0].strip().lower() in ('file', 'image', 'ファイル', '画像', 'category', 'カテゴリ'):
            try:
                code.remove(link)
            except ValueError:
                pass
    text = code.strip_code(normalize=True, collapse=True)
    return re.sub(r"'{2,}", '', text)
