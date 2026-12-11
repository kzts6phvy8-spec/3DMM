# Knowledge Cosmos — Claude Code 開発指示書

## 0. アプリ開発の進め方（最優先・2026-11-25に利用者が決定）

アプリ開発は、`docs/process/roadmap.md` の「一人アプリ開発ロードマップ（全11ステップ）」に沿って進める。

- アイデアの発掘 → 要件定義とLP → 広告で需要検証 → CPAで判定 →（需要ありのときだけ）開発 → SNS運用（並行）→ 課金付きMVP → CVRで判定 → 改善ループ → PMFの確認 → スケール。
- 需要の判定（ステップ4）を通る前に、本格的な開発を始めない。今どのステップにいるかを確かめてから作業する。
- 判定がNOなら、数字を添えてピボットか継続かを利用者に示す（決めるのは利用者）。広告などお金がかかる作業は、必ず事前に了承を得る。
- このロードマップと、以下の古い方針（自分が楽しいものを作る・MVPの定義など）が食い違うときは、ロードマップを優先する。

## 1. プロジェクトの目的

Knowledge Cosmosは、知識同士のつながりを3D宇宙空間として可視化する個人向けナレッジグラフアプリである。

単なるメモアプリや一般的なマインドマップではなく、知識の関係性を探索し、新しい発見を生み出すことを目的とする。

初期段階では個人利用を前提とし、将来的な一般公開・収益化を視野に入れる。

## 2. 開発者・利用者について

- **返答は常に日本語で書く。** 簡潔にする。
- **呼び方を区別する**（2026-11-26に決定）：開発者（話している相手）は「あなた」、アプリを使う人全般は「アプリの利用者」と書く。「利用者さん」とあいまいに書かない。
- 利用者はプログラミング初心者である。
- 利用者にとっての原点は「知ることの幸福」（docs/ux/01-strategy.md 1-0）。機能の判断に迷ったら、それが知ることの喜びを深めるかで判断する。
- 事実には出典を明記し、解釈は「意見」として事実と区別する。
  - アプリのファクトチェック機能（確認状態）は2026-11-13に廃止した。開発時の調査で事実を確かめることは続ける。
- 利用者は、GitHubとClaude Codeを使いこなせるようになりたいと考えている。Git・GitHubの操作をするときは、次を守る。
  - 何をするか、なぜするかを、操作の前に説明する。
  - 専門用語は初めて出たときに一言で説明する。
  - 利用者が自分で操作する場面では、押す場所を順番に示す。
  - 新しく使った用語は `docs/learning/github-guide.md` に追記する。
- **プルリクエストのマージは、Claude Codeが行ってよい**（利用者の許可済み）。ただし、ビルドと動作確認が通ってからマージし、何をマージしたかを報告する。
- **案やアイデアを求められたときは、挙げるだけにする。** 実装するかどうかは利用者が判断する。勝手に実装したり、おすすめを押しつけたりしない。
- 主な操作端末はiPhoneである。
- 専門用語を使う場合は簡潔な説明を添える。
- 大きな変更を行う場合は、変更内容と理由を事前に説明する。
- 操作が必要な場合は、次に押す場所を具体的に説明する。

## 3. 基本方針

1. iPhoneでの操作性を最優先する。
2. 3D宇宙空間をアプリの中心的なUIとする。
3. 知識はノード、関係性はエッジとして管理する。
4. 手動登録とAI補助登録を両立する。
5. AIの提案を自動的に確定しない。
6. データを端末内に保存する。
7. JSONによるエクスポート・インポートを実装する。
8. 将来的なPC対応とクラウド同期を妨げない設計にする。
9. UIとデータ処理、AI処理を分離する。
10. 動作確認できない機能を完成したと報告しない。

## 4. MVPで実装する機能

### 必須機能

- 3D宇宙空間
- 知識ノードの登録・編集・削除
- ノード間の接続
- 関係性の種類と説明
- ノードの自由配置
- 配置情報の保存
- iPhone向けタッチ操作
- 知識検索
- ノード詳細表示
- IndexedDBによる保存
- JSONエクスポート・インポート

### AI補助機能

- 文章から知識候補を抽出
- 関連する知識を提案
- 関係性の候補を提案
- ユーザーが確認して採用する仕組み

AI機能は交換可能なインターフェースとして設計する。APIキーをフロントエンドに埋め込まない。API接続が未設定の場合も、手動機能は正常に動作させる。

## 5. UIの方向性

- ダークテーマ
- 宇宙空間をイメージした背景
- 星・惑星状のノード
- 知識間をつなぐ光の線
- シンプルで直感的な操作
- iPhoneの縦画面を優先
- 詳細画面はボトムシート形式
- 小さすぎるタッチ対象を避ける

見た目だけのモックアップは禁止。ボタンや操作部品には実際の機能を実装する。

## 6. 技術方針

React、TypeScript、Vite、Three.js、React Three Fiber、IndexedDBを基本候補とする。

ただし、開発開始時に既存リポジトリを調査し、すでに適切な構成がある場合は無断で全面変更しない。

## 7. データ設計

詳細は `src/types.ts` と `docs/ux/03-structure.md` を正とする。

- **星（KnowledgeNode）**：百科事典の1項目。
  - 登録済み（known）と、まだ知らない星（unknown）がある。
  - 区別用の補足・別名・種類・概要を持つ。
- **記述（Statement）**：星に属する1つの文。
  - 事実か意見か、話題、出典IDを持つ。
  - 本文中の `[[@星ID]]` は星へのリンク。
- **出典（Source）**：独立したデータ。複数の記述から使い回す。
- **意味のつながり（Relation）**：自分で結ぶ線。理由の事実／意見の区別と出典を持つ。
- **言及のつながり**：記述のリンクから自動で計算する。保存しない。
- **関わり方の記録**：星を開いた回数など。`src/lib/engagement.ts`。保存キー `engagement-v1`（知識のデータとは別）。バックアップにも含める。
- **AIで調べるの回数**：無料は月20回・有料は月300回（ログイン必須。2026-11-25に利用者が決定）。表と関数は `supabase/ai_quota.sql`。
- **同期**：Supabase に預ける（`src/sync/`、表と決まりは `supabase/schema.sql`）。有料（`profiles.plan = 'paid'`）の本人だけが読み書きできる。アプリに入れてよいのは公開してよい鍵（publishable）だけ。秘密の鍵（secret / service_role）は絶対に入れない。
- **連続記録**：言葉クイズをやった日の一覧（つながりパズルは2026-11-19に廃止）。`src/lib/streak.ts`。保存キー `activity-v1`（知識のデータとは別）。バックアップにも含める（復元時は足し合わせる）。
- **確認状態はない**（2026-11-13に廃止）。旧データの `manualCheck`・`checkNote` は、読み込み時とバックアップ復元時に `dropCheckFields` で取り除く。
- 保存キー：`cosmos-v2`。旧形式 `cosmos-v1` は読み込み時に移行し、旧データは消さずに残す。
- 削除や編集で整合性が壊れないようにする。
  - リンクされた星を消すと「まだ知らない星」に戻す。
  - どこからも参照されない「まだ知らない星」は自動で消す。

## 8. 開発ルール

- 一度に大量の機能を追加しない。
- 小さな単位で実装・テストする。
- 変更前に既存ファイルを確認する。
- 既存機能を壊さない。
- 未確認の仕様を勝手に補完しない。
- エラーを隠さない。
- テストが失敗した場合は原因を説明する。
- 変更したファイルと変更内容を報告する。
- 必要に応じてGitのコミットを作成する前に利用者へ確認する。
- データ消失につながる操作は慎重に扱う。

## 9. 開発の進行順序

- Phase 1：プロジェクト構造と基本画面
- Phase 2：3D宇宙空間の表示
- Phase 3：知識ノードの登録・編集・削除
- Phase 4：知識間の接続
- Phase 5：タッチ操作と自由配置
- Phase 6：IndexedDB保存
- Phase 7：検索・詳細表示
- Phase 8：JSONバックアップ
- Phase 9：AI補助登録
- Phase 10：iPhone実機での動作検証

各フェーズの完了条件を確認してから次へ進む。

## 10. 最初のタスク

最初から全機能を実装しないこと。最初の段階では、AI機能・会員登録・課金・クラウド同期を実装しない。

- 2026-11-14：利用者の要望で、端末の同期（有料プランの機能）とそのためのログインを追加した（docs/ux/02-scope.md F18）。
- 2026-11-20：有料プランの支払い（Stripe・月額と年額）を追加した（docs/billing-setup.md）。

## 11. 完成の定義

MVPは、利用者が自分の知識を登録し、知識同士を接続し、iPhoneの3D宇宙空間で自由に探索でき、データを保存・復元できる状態を指す。

見た目だけ完成していても、データ保存や操作が機能しない場合は完成とみなさない。

## 12. UX設計（5レイヤー）

`docs/ux/` で、UXの5段階（戦略→要件→構造→骨格→表層）を下の層から順に定義している。

- 実装は、確定済みの層の定義に従う。
- 土台の3層（戦略・要件・構造）は、Webとアプリで共通にする。
- Web版を先に完成させ、後でアプリに翻訳する。

## 13. 現在のコード構成（開発メモ）

```
src/
  types.ts                データの形（星・記述・出典・つながり）
  lib/knowledge.ts        リンク・言及のつながりの決まり（画面から独立）
  lib/engagement.ts       関わり方の記録（星を開いた回数など）
  lib/report.ts           今月の発見レポートの計算
  lib/day.ts              日付の文字列・日付で決まる乱数（つながりパズルは2026-11-19に廃止）
  lib/compare.ts          友達の宇宙と重ねる（宇宙カードの作成・読み込み・比較）
  lib/quiz.ts             言葉クイズ（出題の順番・4択の作り方）
  lib/streak.ts           毎日の連続記録（やった日の一覧から日数を数える）。起動時のカードは components/StreakCard.tsx
  lib/plan.ts             言葉クイズの回数の入口（今は常に無料扱い。有料プランの支払い・同期の有料かどうかは Supabase の profiles で決まる）
  ai/search.ts            「🔭 AIで調べる」：Supabase の Edge Function（supabase/functions/ai-search。鍵で Gemini／Claude を切り替え）を呼び、結果を確かめる。結果を星にするのは useCosmos の applyAiSearch
  sync/                   端末の同期（config：接続先と公開してよい鍵／payload：圧縮／sync：ログイン・そろえ方）
                          有料プランの支払い（Stripe）も sync.ts（startCheckout・openBillingPortal）。関数は supabase/functions/billing、手順は docs/billing-setup.md
  lib/search.ts           検索（ひらがな／カタカナ等の違いを吸収）
  lib/ownStars.ts         「自分の星だけ表示」の決まり（自分の星＝登録済みで初期セット以外。開いている星は隠さない）。切り替えは useCosmos の ownOnly（保存しない。開き直すと元に戻る）
  lib/linkTypes.ts        言及の線の種類（AIの推測）。データは data/linkTypes.json（星IDの組→種類の記号、違う意味のリンクの一覧）。Claude Code が初期セットの文を読んで分類した。使い道は、画面の上の「線の種類」から開く絞り込み（宇宙に出す線を種類で選ぶ。絞り込み中は種類の色で描く）だけ。星の画面には出さない（2026-11-28 あなたの指示）
  lib/searchHistory.ts    検索履歴（「探す」の結果から開いた星を10個まで。保存キー search-history-v1、端末の中だけ。バックアップ・同期には含めない）
  lib/warmup.ts           手が空いているときに、検索の索引などの重い下ごしらえを先に済ませる
  lib/labelRegistry.ts    星の名前ラベルの要素（決まった数を使い回す。星が多くても軽く）
  lib/externalSearch.ts   「調べる」ボタン用の外部検索
  storage/repository.ts   保存処理（IndexedDB）と旧形式からの移行
  store/useCosmos.ts      アプリの状態と操作（Zustand）
  data/buildDataset.ts    初期データを [[名前]] 形式から組み立てる
  lib/clusterLayout.ts    初期セットの星の配置（2026-12-11 あなたが決定）。分野ごとの星団に分け、つながりの多い分野どうしを隣に置く（多次元尺度構成法）。大きな分野は中のつながりで小星団に分ける。同じデータなら毎回同じ配置
  data/relayout.ts        使っている端末を新しい配置に1回だけ並べ直す（useCosmos の LAYOUT_FLAG）。自分の星・まだ知らない星・自分で動かした星（placedByHand。ドラッグで付く）は、近くにあった初期セットの星について行く。復元・同期で古い配置が戻ったときも当て直す
  lib/viewport.ts         「焦点」の計算（2026-12-11 あなたが決定：B＋E）。見える範囲（上のバーの下〜詳細パネルの上、左右の安全領域の内側）を画面の部品から読み、関連する星が入るカメラの距離を求める。引く距離の上限 FOCUS_ZOOM_CAP（近い30個が入る距離の2.5倍）は暫定。実機で調整する
  components/OffscreenIndicators.tsx 画面の外にある、つながっている星の案内（8方向の矢印＋数。押すと一覧、選ぶとその星へ移る＝既存の navigate）。見える範囲が140pxより低いとき（パネルを広げたとき・横向き）は出さない
  components/NeighborChip.tsx 「つながっている星」のボタン1個分（星の画面と、画面外の案内の一覧で共用）
  components/CategoryLabels.tsx 分野の名前を星団の真ん中に出す（宇宙の外まで引いたときだけ。星を開いている間・絞り込み中は出さない）
  data/vital.json         初期セット第3弾（Wikipedia基本1000項目。scripts/build_vital.py で作成）
  data/vital10k.json      初期セット第4弾（Wikipedia「1万の項目」から約8,700個。scripts/build_vital10k.py で作成）
  data/applyRefresh.ts    初期セットの文の作り直し（Wikipediaの今の記事に合わせる）を端末に1回だけ反映する。差し替え一覧は data/refresh/<年-月>.json（置くだけで読み込まれる）。手順は docs/process/wikipedia-refresh.md。復元・同期で古いデータに戻ったときのため、復元・同期のあとにも文字の壊れた文の直しと差し替え一覧を当て直す（useCosmos の repairStarterText。2026-12-09）
  data/trivia.json        初期セット第7弾（クイズ・雑学向けの分野。Wikipediaのカテゴリから約4,500個。scripts/build_trivia.py で作成）
  data/more.json          初期セット第8弾（少ない分野を補う・雑学向け・よく調べられる言葉。Wikipediaのカテゴリと閲覧数ランキングから約3万個。scripts/build_more.py で作成。2026-12-11）
  data/curated.json       説明文を「体験の種」になる文に選び直した星のキー（docs/ux/01-strategy.md 1-0-1 の C）。scripts/curate_statements.py で選び直すと足される。Wikipediaの文の作り直し（refresh_starter.py）はこの星を差し替えない
  data/memoKeys.json      利用者のメモから作った星のキーだけの一覧（以前の初期セット第5・6弾。2026-11-21に初期セットから外し、元データもリポジトリから消した）。初期セットをまとめて削除しても消さず、読み込み時に「自分の星」にする。初期セットの星に書き足されていたメモの文（198個。IDだけを extraStatements に持つ）は、2026-11-26に利用者の指示で消し、その星（extra の193個）は初期セットに戻した（mergeDataset.ts の fixMemoData）
  data/corrections.json   初期セットの壊れた記述の直し方（元データは直し済み）。端末のデータには data/applyCorrections.ts で1回だけ反映（版は useCosmos.ts の FIX_FLAG）
  components/StarField.tsx 星をまとめて描く・タップ／長押しの判定（星が多くても軽く）
  sampleData.ts           初回起動時のサンプル
  components/             画面部品（3D空間・ボトムシート・フォーム）
  chain/                  Knowledge Chain（知識のつながりをたどる探索ゲーム）の試作品。3Dのアプリとは独立。仕様は docs/chain/spec.md
```

- 開発サーバー: `npm run dev`
- ビルド確認: `npm run build`（最初に Knowledge Chain のステージの検証 `npm run validate:chain` が走る）
- 言葉クイズの問題の作り直し: `python3 scripts/build_quiz.py <Wikipediaの要約.json> src/data/quizWords.json`。選択肢の説明は scripts/quiz_definitions.json の書き直した文に差し替わる（2026-12-08 あなたが決定：答えの言葉・その一部・訳語・別名を説明に入れない、30〜55字、事実はWikipediaだけ。決まりは scripts/quiz_definition_rules.txt。null は出さない言葉）。選択肢はA〜D、正解と長さの近い説明を選ぶ（lib/quiz.ts）
- 言葉クイズの問題を毎週足す（2026-12-08 あなたが決定。予約で毎週日曜の午後に自動で起動し、約70語足してマージする）: 手順は docs/process/quiz-weekly.md、道具は `python3 scripts/quiz_weekly.py fetch|add`
- 初期セット第3弾の作り直し: `python3 scripts/build_vital.py <既存の星の名前一覧.json> src/data/vital.json`（Wikipediaの制限に配慮して待ちながら取得する）
- 初期セット第4弾の作り直し: `python3 scripts/fetch_vital10k.py <作業フォルダ>` で記事の冒頭を取得し、`python3 scripts/build_vital10k.py <一覧.json> <記事.json> <既存の星の名前.json> src/data/vital10k.json`
- 初期セット第7弾の作り直し: `node --experimental-strip-types scripts/dump_starter_names.ts > <作業フォルダ>/starter-specs.json` のあと、`python3 scripts/fetch_trivia.py <作業フォルダ>` で記事の冒頭を取得し（1〜2時間。途中から再開できる）、`python3 scripts/build_trivia.py <作業フォルダ> src/data/trivia.json`。分野（カテゴリ）は `scripts/fetch_trivia_cats.py`
- 初期セット第8弾の作り直し: `scripts/dump_starter_names.ts` で starter-specs.json を作ったあと、`python3 scripts/fetch_more.py cats|views|articles <作業フォルダ>`（記事の取得は1日がかり。途中から再開できる）、`python3 scripts/build_more.py <作業フォルダ> src/data/more.json`。初期セットを増やして星団の位置が変わるときは、`useCosmos.ts` の `LAYOUT_FLAG` の版も上げる（使っている端末を新しい並べ方にそろえる）
- 初期セットの文の作り直し（半年に1回くらい。まだ一度もしていない）: docs/process/wikipedia-refresh.md の手順。`python3 scripts/refresh_starter.py <作業フォルダ>` で確かめ、`--write` で書き込む
- 説明文の選び直し（体験の種）: `python3 scripts/curate_statements.py <選んだ文.json> <版の名前> <作業フォルダ>`。選んだ文は記事の本文の文のまま。元データと差し替え一覧（data/refresh/<版>.json）を書く（選ぶ基準は scripts/curate_rules.txt。2026-12-02に全体へ広げた：版 2026-12-c2、3,850個）
- 名前の由来（話題「名前の由来」。星の画面で見出し付き）: `python3 scripts/add_name_origin.py <選んだ文.json> <版の名前> <作業フォルダ>`。出典に書かれた由来がある星すべてに付ける（2026-12-08 あなたが決定。推測では書かない）。Wikipediaの本文の文のほか、ウィクショナリーの語源から作った文も使う（出典はウィクショナリー。元データの `wkt`、差し替え一覧の `sources`／`newSources`）。版 2026-12-e1（1,428個）・2026-12-e2（2,469個。うちウィクショナリー474個）、合わせて3,897個。「AIで調べる」でも、確かめられた名前の由来を話題「名前の由来」で書かせる
- 利用者の個人的なメモ（クイズ年表・知識メモ）は、リポジトリが公開されているため置かない（2026-11-21に利用者が決定）
- 初期セットを増やしたら、`src/store/useCosmos.ts` の `STARTER_FLAG` の版を上げる（使っている端末に1回だけ追加される）
