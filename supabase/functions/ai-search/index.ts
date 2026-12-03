// AIで調べる：言葉を受け取り、AIにWebを検索させて「概要・記述（出典付き）・枝分かれする言葉」を返す。
// Supabase の Edge Functions（サーバー側で動く小さな処理）で動かす。AIの秘密の鍵は Supabase の Secrets にだけ置き、
// アプリには入れない。使えるのは、ログインしている本人だけ。回数は無料が月20回・有料が月300回（supabase/ai_quota.sql）。
// 使うAIは、預けた鍵で決まる（交換できるようにするため）：
//   GEMINI_API_KEY があれば Google の Gemini（Google検索で確かめる）。モデルは GEMINI_MODEL で変えられる
//   なければ ANTHROPIC_API_KEY で Claude（Web検索で確かめる）
// Claude 用の部品は重いので、Claude を使うときだけ読み込む（起動を軽くするため）
import type Anthropic from 'npm:@anthropic-ai/sdk';
import { createClient } from 'npm:@supabase/supabase-js@2';

const MODEL = 'claude-opus-5-5';
const MAX_CONTINUE = 4;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

/** 画面に返すときは、外のサービスのエラーの詳しい文（detail）を外し、記録（ログ）にだけ残す（2026-11-27 セキュリティの点検） */
function publicBody(body: unknown): unknown {
  if (body && typeof body === 'object' && 'detail' in body) {
    const { detail, ...rest } = body as Record<string, unknown>;
    console.error('detail', String(detail).slice(0, 500));
    return rest;
  }
  return body;
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(publicBody(body)), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const RELATION_TYPES = ['causal', 'similarity', 'historical', 'opposition', 'application', 'partWhole', 'category', 'place', 'other'];
const STAR_KINDS = ['person', 'concept', 'event', 'place', 'work', 'term', 'other'];

const urlList = { type: 'array', items: { type: 'string' }, description: '根拠にしたページのURL（Web検索で実際に開いたもの）' };

// 結果はこの道具（submit_result）を呼んでもらう形で受け取る。形が必ずそろうように strict にする。
const submitTool = {
  name: 'submit_result',
  description: '調べ終えたら、結果をこの形で1回だけ提出する。',
  strict: true,
  input_schema: {
    type: 'object',
    additionalProperties: false,
    required: ['title', 'qualifier', 'kind', 'summary', 'statements', 'branches', 'sources'],
    properties: {
      title: { type: 'string', description: '言葉の正式な見出し語（日本語）' },
      qualifier: { type: 'string', description: '同名の別のものと区別する短い補足。不要なら空文字' },
      kind: { type: 'string', enum: STAR_KINDS },
      summary: { type: 'string', description: '何であるかを1文で（60字程度まで）' },
      statements: {
        type: 'array',
        description: 'この言葉についての事実を2〜4文。由来・語源・考案者など、クイズになりそうな事実を優先',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['text', 'topic', 'source_urls'],
          properties: {
            text: { type: 'string' },
            topic: { type: 'string', description: '例：定義・名前の由来・歴史・人物。短い言葉で。名前の由来・語源を書いた文は必ず「名前の由来」' },
            source_urls: urlList,
          },
        },
      },
      branches: {
        type: 'array',
        description: 'この言葉から派生・関連して知る価値のある言葉を5〜8個。調べた人が「これも知った」と思えるもの',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'reason', 'relation_type', 'bridge', 'source_urls'],
          properties: {
            name: { type: 'string', description: '言葉の見出し語（日本語）' },
            bridge: {
              type: 'boolean',
              description: '元の言葉とは別の分野への、意外だが確かなつながりなら true。branches のうち、ちょうど1つだけを true にする',
            },
            reason: { type: 'string', description: 'なぜつながるかを1文で。例：「オズボーンのチェックリストを、英語の頭文字で7つにまとめたもの」' },
            relation_type: { type: 'string', enum: RELATION_TYPES },
            source_urls: urlList,
          },
        },
      },
      sources: {
        type: 'array',
        description: '上で使ったURLすべての一覧',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['url', 'title'],
          properties: { url: { type: 'string' }, title: { type: 'string' } },
        },
      },
    },
  },
};

const SYSTEM = `あなたは、日本語の言葉を調べる手伝いをする。利用者は、日常で気になった言葉を調べ、そこから派生する言葉を知っていくことを楽しんでいる。
- 必ずWeb検索で確かめてから答える。検索で確かめられなかったことは書かない。
- 記述と枝のそれぞれに、根拠にしたページのURLを付ける。URLは検索結果に実際に出てきたものだけを使う。
- 枝（branches）は、元の言葉から派生したもの・元になったもの・考えた人・似た手法・対になるものなど、たどると知識が広がる言葉を選ぶ。ありふれた一般語（例：「アイデア」「方法」）は避ける。
- 枝のうち、ちょうど1つは「別の分野への橋」にして bridge を true にする。元の言葉とは違う分野（例：政治→美術、科学→文学、食べ物→歴史、言葉→生き物）で、意外だが検索で確かめられたつながりを選ぶ。理由（reason）には、どう結びつくかを具体的に1文で書く（例：七月革命 →「民衆を導く自由の女神」：「ドラクロワのこの絵は、七月革命の『栄光の三日間』を描いたもの」）。
- 言葉の名前の由来・語源が検索で確かめられたら、記述の1つにして topic を「名前の由来」にする。外来語（英語名など）なら、元の言語の言葉とその意味を書く（例：ジャガー →「南米の先住民の言葉"ヤガー"から来ており、『一突きで殺す者』という意味を含む」）。名前に面白い由来があるときも書く。確かめられなければ書かない（推測で作らない）。`;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POSTで呼んでください' }, 405);

  // ---- 本人確認と、今月の回数 ----
  const auth = req.headers.get('Authorization') ?? '';
  // 接続先と公開してよい鍵は、Supabase が自動で用意する。なければアプリと同じもの（公開してよい鍵）を使う
  const url = Deno.env.get('SUPABASE_URL') ?? 'https://qhaxsvljyohdohromjch.supabase.co';
  const anon = Deno.env.get('SUPABASE_ANON_KEY') ?? 'sb_publishable_hG5FBFMHuLcKpVhgLAd4-A_fMmLyTXB';
  const sb = createClient(url, anon, {
    global: { headers: { Authorization: auth } },
  });
  const { data: userData, error: userError } = await sb.auth.getUser();
  if (userError || !userData.user) return json({ error: 'ログインしてください', code: 'login' }, 401);
  const userId = userData.user.id;
  const geminiKey = Deno.env.get('GEMINI_API_KEY');
  const claudeKey = Deno.env.get('ANTHROPIC_API_KEY');
  if (!geminiKey && !claudeKey) return json({ error: 'AIの鍵がまだ登録されていません', code: 'nokey' }, 503);

  // 入力を先に確かめる（正しくない入力で回数を使わないように）
  let query = '';
  try {
    query = String((await req.json()).query ?? '').trim();
  } catch {
    /* 下で弾く */
  }
  if (!query || query.length > 100) return json({ error: '調べる言葉を1〜100文字で入れてください', code: 'input' }, 400);

  // 今月の回数（無料は月20回・有料は月300回。数えるのは supabase/ai_quota.sql の関数）。
  // AIを呼ぶ前に1回分を数える（同時にたくさん送っても上限を超えないように。2026-11-27 セキュリティの点検）。
  // ai_reserve がまだ作られていなければ、以前のやり方（確かめてから、結果が出たら数える）で動く
  const quotaMessage = (q: { paid?: boolean; limit?: number }) =>
    q.paid
      ? `今月のAIで調べる回数（${q.limit}回）を使い切りました。来月1日に戻ります。`
      : `無料で調べられるのは月${q.limit}回までです。有料プランにすると月300回まで調べられます（「その他」→「アカウントと同期」）。`;
  let reserved: { month: string; used: number; limit: number; paid: boolean } | null = null;
  const { data: rsv, error: rsvError } = await sb.rpc('ai_reserve');
  if (!rsvError) {
    if (!rsv?.ok) {
      if (rsv?.reason === 'quota') return json({ error: quotaMessage(rsv), code: 'quota', quota: { ok: true, used: rsv.used, limit: rsv.limit, paid: rsv.paid } }, 429);
      return json({ error: 'ログインしてください', code: 'login' }, 401);
    }
    reserved = { month: rsv.month, used: rsv.used, limit: rsv.limit, paid: rsv.paid };
  } else {
    console.error('ai_reserve（以前のやり方で数えます）', rsvError.message);
    const { data: quota, error: quotaError } = await sb.rpc('ai_quota');
    if (quotaError || !quota?.ok) {
      console.error('ai_quota', quotaError?.message);
      return json({ error: '回数を数える準備ができていません（管理者が ai_quota.sql を実行する必要があります）', code: 'setup' }, 503);
    }
    if (quota.used >= quota.limit) return json({ error: quotaMessage(quota), code: 'quota', quota }, 429);
  }
  // AIが失敗したら、先に数えた1回分を取り消す（取り消しは管理用の役割だけができる）
  const release = async () => {
    if (!reserved) return;
    const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!key) return console.error('ai_release：管理用の鍵がありません');
    const admin = createClient(url, key, { auth: { persistSession: false } });
    const { error } = await admin.rpc('ai_release', { uid: userId, m: reserved.month });
    if (error) console.error('ai_release', error.message);
  };

  const started = Date.now();
  const work = (geminiKey ? askGemini(query, geminiKey) : askClaude(query, claudeKey!))
    .then(async (r) => {
      // 結果が出たときだけ1回と数える（AIが失敗したときは数えない）
      if (!r.ok) {
        await release();
        return r;
      }
      const body = await r.json();
      if (!body?.result) {
        await release();
        return json(body, r.status);
      }
      if (reserved) return json({ ...body, quota: { ok: true, used: reserved.used, limit: reserved.limit, paid: reserved.paid } }, r.status);
      const { data: after } = await sb.rpc('ai_consume');
      return json({ ...body, quota: after ?? null }, r.status);
    })
    .catch(async (e) => {
      await release();
      throw e;
    })
    .finally(() => console.log('ai-search 所要', Math.round((Date.now() - started) / 1000), '秒'));
  return keepAlive(work);
});

// 答えができるまで時間がかかると、iPhone の Safari が途中で通信を切ることがある（約60秒、推測）。
// そこで、返事をすぐ始め、5秒ごとに空白を送ってつないでおき、最後に答えのJSONを送る（JSONの前の空白は読むときに無視される）。
// 始めに状態（200）を決めてしまうので、失敗したときは本文の error と status で伝える。アプリは本文を見て見分ける。
function keepAlive(work: Promise<Response>): Response {
  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(enc.encode(' '));
      const timer = setInterval(() => {
        try {
          controller.enqueue(enc.encode(' '));
        } catch {
          /* 相手が切ったあとは何もしない */
        }
      }, 5000);
      let out: Record<string, unknown>;
      try {
        const r = await work;
        const text = await r.text();
        try {
          out = JSON.parse(text);
        } catch {
          out = { error: 'AIの結果を読み取れませんでした。もう一度試してください', code: 'incomplete' };
        }
        if (!r.ok) out.status = r.status;
      } catch (e) {
        out = { error: 'AIにつながりませんでした', code: 'network', detail: String(e).slice(0, 200), status: 502 };
      }
      clearInterval(timer);
      try {
        controller.enqueue(enc.encode(JSON.stringify(publicBody(out))));
        controller.close();
      } catch {
        /* 相手が切ったあとは何もしない */
      }
    },
  });
  return new Response(stream, { status: 200, headers: { ...cors, 'Content-Type': 'application/json' } });
}

// ================= Claude =================
async function askClaude(query: string, apiKey: string): Promise<Response> {
  const SDK = (await import('npm:@anthropic-ai/sdk')).default;
  const client = new SDK({ apiKey });
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: 'user', content: `「${query}」を調べてください。` }];
  try {
    for (let i = 0; i <= MAX_CONTINUE; i++) {
      const res = await client.beta.messages.create({
        model: MODEL,
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'low' },
        system: SYSTEM + '\n- 調べ終えたら、submit_result を1回だけ呼んで終える。',
        tools: [{ type: 'web_search_20260209', name: 'web_search', max_uses: 5 }, submitTool],
        messages,
      } as Anthropic.Beta.MessageCreateParamsNonStreaming);

      if (res.stop_reason === 'refusal') return json({ error: 'この言葉は調べられませんでした', code: 'refusal' }, 422);
      const submitted = res.content.find((b) => b.type === 'tool_use' && b.name === 'submit_result');
      if (submitted && submitted.type === 'tool_use') return json({ result: submitted.input, provider: 'claude' });
      // サーバー側の検索の途中で一時停止したら、そのまま続けてもらう
      if (res.stop_reason === 'pause_turn') {
        messages.push({ role: 'assistant', content: res.content });
        continue;
      }
      // 提出せずに終わったら、提出だけを頼む
      messages.push({ role: 'assistant', content: res.content });
      messages.push({ role: 'user', content: 'submit_result を呼んで、結果を提出してください。' });
    }
    return json({ error: 'AIが結果をまとめられませんでした。もう一度試してください', code: 'incomplete' }, 502);
  } catch (e) {
    if (e instanceof SDK.RateLimitError) return json({ error: '混み合っています。少し待ってから試してください', code: 'busy' }, 429);
    if (e instanceof SDK.AuthenticationError) return json({ error: 'AIの鍵が正しくありません', code: 'nokey' }, 503);
    if (e instanceof SDK.APIError) return json({ error: `AIの呼び出しに失敗しました（${e.status}）`, code: 'api' }, 502);
    return json({ error: 'AIにつながりませんでした', code: 'network' }, 502);
  }
}

// ================= Gemini =================
interface GeminiChunk { web?: { uri?: string; title?: string } }
interface GeminiSupport { segment?: { text?: string }; groundingChunkIndices?: number[] }

async function askGemini(query: string, apiKey: string): Promise<Response> {
  // Google検索（グラウンディング）は無料枠では使えない（Googleの料金表で「Not available」）。有料枠の gemini-3.8-flash だけを使う。
  // モデルは Secrets の GEMINI_MODEL で変えられる。見つからない（404）ときだけ、Googleが勧めるモデルで1回試す
  const models: string[] = [Deno.env.get('GEMINI_MODEL') || 'gemini-3.8-flash'];
  const prompt =
    `「${query}」を、Google検索で確かめながら調べてください。\n` +
    '結果は、次のJSONスキーマに合うJSONだけで答えてください（前後に説明や```を付けない）。source_urls と sources は空の配列でかまいません（出典はこちらで付けます）。\n' +
    JSON.stringify(submitTool.input_schema);
  // 考える深さは浅く（low）して、速く・安くする（2026-11-20に利用者が決定）
  const body = (withSchema: boolean, lowThinking: boolean) => ({
    systemInstruction: { parts: [{ text: SYSTEM }] },
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    tools: [{ google_search: {} }],
    generationConfig: {
      ...(withSchema ? { responseMimeType: 'application/json', responseJsonSchema: submitTool.input_schema } : {}),
      ...(lowThinking ? { thinkingConfig: { thinkingLevel: 'low' } } : {}),
    },
  });

  // Googleが返した理由の文を取り出す（画面とLogsに出して、原因がわかるようにする）
  const reasonOf = async (r: globalThis.Response) => reasonText(await r.text());
  const reasonText = (t: string) => {
    try {
      const err = JSON.parse(t)?.error ?? {};
      // 上限（429）のときは、どの上限に当たったか（quotaId と上限の数）だけを短く出す。画面の文字数に収めるため
      const quotas: string[] = [];
      for (const d of Array.isArray(err.details) ? err.details : []) {
        for (const v of Array.isArray(d?.violations) ? d.violations : []) {
          if (v?.quotaId) quotas.push(`${v.quotaId}${v.quotaValue !== undefined ? `=${v.quotaValue}` : ''}`);
        }
      }
      if (quotas.length) return quotas.join(', ').slice(0, 200);
      const msg = String(err.message ?? t);
      // 文の後ろのほうにある「* Quota exceeded for metric: …, limit: 0, model: …」を取り出す（前半の決まり文句は省く）
      const hits = [...msg.matchAll(/metric:\s*([^,\s]+),\s*limit:\s*(\d+)/g)].map(
        (m) => `${m[1].split('/').pop()} 上限${m[2]}`,
      );
      if (hits.length) return [...new Set(hits)].join(', ').slice(0, 200);
      return msg.replace(/^You exceeded your current quota[^]*?ai\.dev\/rate-limit\.?\s*/, '').slice(0, 200) || msg.slice(0, 200);
    } catch {
      return t.slice(0, 200);
    }
  };
  const call = (model: string, withSchema: boolean, lowThinking = true) =>
    fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(body(withSchema, lowThinking)),
      // 返事が来ないまま待ち続けないように、時間を区切る。検索しながら考えるので時間がかかることがある。
      // Supabase の関数は150秒で止められ、アプリは120秒で打ち切るので、それより前の100秒にする
      signal: AbortSignal.timeout(100000),
    });

  let res: globalThis.Response | null = null;
  const tried: string[] = [];
  try {
    for (let i = 0; i < models.length && i < 6; i++) {
      const model = models[i];
      let r = await call(model, true);
      // 検索と決まった形の答え（スキーマ）を同時に使えないモデルなら、スキーマなしでもう一度
      if (r.status === 400) {
        console.error('gemini 400（スキーマなしで試し直す）', model, (await r.text()).slice(0, 500));
        r = await call(model, false);
      }
      // 考える深さの設定を受け付けないモデルなら、設定なしでもう一度
      if (r.status === 400) {
        console.error('gemini 400（考える深さの設定なしで試し直す）', model, (await r.text()).slice(0, 500));
        r = await call(model, false, false);
      }
      if (r.status === 429 || r.status === 404) {
        const raw = await r.text();
        // Logs には、Googleの返事を切らずに残す（原因を調べるため）
        console.error('gemini', model, r.status, raw.slice(0, 2000));
        // 「このモデルは新しい利用者には使えません。models/○○ を使ってください」と言われたら、そのモデルでも試す
        const suggested = raw.match(/use models\/([\w.-]+)/)?.[1]?.replace(/\.$/, '');
        if (r.status === 404 && suggested && !models.includes(suggested)) models.push(suggested);
        tried.push(`${model}（${r.status}）：${reasonText(raw)}`);
        continue;
      }
      res = r;
      break;
    }
  } catch (e) {
    const timedOut = e instanceof DOMException && e.name === 'TimeoutError';
    console.error('gemini fetch failed', String(e));
    return json(
      timedOut
        ? { error: 'AIの返事が100秒来ませんでした。もう一度試してください', code: 'network', detail: 'timeout 100s' }
        : { error: 'AIにつながりませんでした', code: 'network', detail: String(e).slice(0, 200) },
      502,
    );
  }
  if (!res) {
    // 原因の切り分け：Google検索を付けずに、短い文だけで1回試す（答えは使わない）。
    // これが通るなら「モデルは使えるが、Google検索（グラウンディング）が無料枠で使えない」とわかる
    let probe = '';
    const probeModel = models.find((m) => tried.some((t) => t.startsWith(`${m}（429）`))) ?? models[0];
    console.error('gemini probe (検索なし) 開始', probeModel);
    try {
      const p = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(probeModel)}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'OKとだけ答えてください' }] }] }),
        signal: AbortSignal.timeout(30000),
      });
      const pt = await p.text();
      console.error('gemini probe (検索なし)', probeModel, p.status, pt.slice(0, 1000));
      probe = p.ok ? `検索なしなら ${probeModel} は使える（Google検索が無料枠で使えない可能性）` : `検索なしでも ${probeModel} は ${p.status}`;
    } catch (e) {
      console.error('gemini probe (検索なし) 失敗', probeModel, String(e));
      probe = `検索なしの確認は ${probeModel} から30秒返事なし`;
    }
    return json({ error: '無料枠で使える回数を超えたか、このモデルは無料枠で使えません', code: 'busy', detail: `【${probe}】 ` + tried.join(' ／ ').slice(0, 500) }, 429);
  }
  if (res.status === 401 || res.status === 403) {
    const why = await reasonOf(res);
    console.error('gemini auth', res.status, why);
    return json({ error: 'AIの鍵が正しくないか、使えない設定です', code: 'nokey', detail: why }, 503);
  }
  if (!res.ok) {
    const detail = await reasonOf(res);
    console.error('gemini error', res.status, detail);
    return json({ error: `AIの呼び出しに失敗しました（${res.status}）`, code: 'api', detail }, 502);
  }

  const data = await res.json();
  const cand = data?.candidates?.[0];
  if (!cand) return json({ error: 'この言葉は調べられませんでした', code: 'refusal' }, 422);
  const text: string = (cand.content?.parts ?? []).map((p: { text?: string }) => p.text ?? '').join('');
  const result = parseJson(text);
  if (!result) return json({ error: 'AIの結果を読み取れませんでした。もう一度試してください', code: 'incomplete' }, 502);

  // 出典は、Google検索で実際に使われたページ（groundingChunks）から付ける。AIが書いたURLは使わない
  const meta = cand.groundingMetadata ?? {};
  const chunks: GeminiChunk[] = meta.groundingChunks ?? [];
  const supports: GeminiSupport[] = meta.groundingSupports ?? [];
  const pages = chunks.map((c) => ({ url: c.web?.uri ?? '', title: c.web?.title ?? '' }));
  const urlsFor = (t: unknown): string[] => {
    const s = typeof t === 'string' ? t : '';
    if (!s) return [];
    const idx = new Set<number>();
    for (const sp of supports) {
      const seg = (sp.segment?.text ?? '').trim();
      if (seg.length >= 6 && (s.includes(seg) || seg.includes(s))) for (const k of sp.groundingChunkIndices ?? []) idx.add(k);
    }
    return [...idx].map((k) => pages[k]?.url).filter((u): u is string => !!u);
  };
  const all = pages.map((p) => p.url).filter(Boolean);
  const r = result as Record<string, unknown>;
  const statements = (Array.isArray(r.statements) ? r.statements : []).map((st: Record<string, unknown>) => {
    const own = urlsFor(st.text);
    // 文ごとの対応が取れなければ、検索で使った最初のページを出典にする（出典なしにはしない）
    return { ...st, source_urls: own.length ? own : all.slice(0, 2) };
  });
  const branches = (Array.isArray(r.branches) ? r.branches : []).map((b: Record<string, unknown>) => ({ ...b, source_urls: urlsFor(b.reason) }));
  return json({
    result: { ...r, statements, branches, sources: pages.filter((p) => p.url) },
    provider: 'gemini',
    // Google検索の候補（Googleの決まりで表示が必要とされている部分）。アプリ側で表示する
    searchEntryPoint: meta.searchEntryPoint?.renderedContent ?? null,
  });
}

function parseJson(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try {
    return JSON.parse(t);
  } catch {
    const a = t.indexOf('{');
    const b = t.lastIndexOf('}');
    if (a >= 0 && b > a) {
      try {
        return JSON.parse(t.slice(a, b + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}
