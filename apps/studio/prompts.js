// 開発エディタ（プロンプトエディタ）: 今の状況を選ぶと、生徒が書くところだけを出し、
// 説明書・コード・素材の一覧・これまでの経緯などは自動で付けて、ChatGPT に送る文章を組み立てる。

/**
 * 状況ごとの入力欄。type は textarea（既定）/ version（戻る版を選ぶ）/ snapshot（画面の状態を取り込む）
 * required が付いた欄が空なら、コピーする前に知らせる。
 */
export const PURPOSES = [
  {
    id: "new",
    label: "新しく作る",
    hint: "作りたいゲームを書くと、説明書といっしょに1回で送れます",
    fields: [
      {
        key: "idea",
        label: "作りたいゲーム",
        required: true,
        placeholder:
          "例: ねこが空から落ちてくる魚を集めるゲーム。爆弾にさわったら失敗。だんだん速くなる。",
      },
    ],
  },
  {
    id: "bug",
    label: "ゲームがバグった",
    hint: "動くけれど思ったとおりにならないとき（何もないところで当たる・見えない・動かない など）",
    fields: [
      {
        key: "problem",
        label: "何がおかしい？",
        required: true,
        placeholder: "例: 敵にさわっていないのに体力が減る",
      },
      {
        key: "expect",
        label: "本当はどうなってほしい？（なくてもよい）",
        placeholder: "例: 敵の絵に重なったときだけ減ってほしい",
      },
      { key: "snapshot", type: "snapshot", label: "おかしな場面の画面の状態（なくてもよい）" },
    ],
  },
  {
    id: "unstable",
    label: "AIの出力が不安定になった",
    hint: "前に直したところが元に戻る・ルールを守らない・話が通じない、新しいチャットにしたら前の話を忘れていた、など",
    fields: [
      {
        key: "problem",
        label: "困っていること（なくてもよい）",
        placeholder: "例: さっき直した当たり判定が、また元に戻ってしまう",
      },
    ],
  },
  {
    id: "revert",
    label: "前のバージョンに戻して作る",
    hint: "前の版のアイデアのほうがよかったので、その版から作り直したいとき",
    fields: [
      { key: "ver", type: "version", label: "戻る版", required: true },
      {
        key: "wish",
        label: "その版から何をしたい？",
        required: true,
        placeholder: "例: この版のまま、敵の数だけ増やしたい",
      },
    ],
  },
  {
    id: "assets",
    label: "素材に関する依頼",
    hint: "画像・効果音・BGM を入れて、AIに覚えてもらう・ゲームで使ってもらう",
    // mode: "tell"（使える素材をAIに伝えるだけ）/ "request"（素材に関する依頼を作る）
    modes: [
      { id: "tell", label: "使える素材をAIに伝える" },
      { id: "request", label: "素材に関する依頼を作成" },
    ],
    fields: [
      {
        key: "usage",
        label: "素材をどう使う？",
        required: true,
        showIf: (v) => assetMode(v) === "request",
        placeholder:
          "例: 「主人公」をプレイヤーの絵に、「コインの音」を星を取ったときに、「BGM1」をずっと流す",
      },
    ],
  },
  {
    id: "newai",
    label: "新しいAIで途中から始める",
    hint: "新しいチャットや別のAI（Gemini など）で、これまでの流れごと今の続きから作る",
    fields: [
      {
        key: "wish",
        label: "続きでやりたいこと（なくてもよい）",
        placeholder: "例: ボスを追加したい",
      },
    ],
  },
];

/** 「素材に関する依頼」で選んでいるほう（既定は「使える素材をAIに伝える」） */
export function assetMode(values) {
  return values?.mode === "request" ? "request" : "tell";
}

/** 今の入力で出す欄（showIf があれば、それが true のときだけ） */
export function visibleFields(purpose, values) {
  return purpose.fields.filter((f) => !f.showIf || f.showIf(values ?? {}));
}

export function purposeById(id) {
  return PURPOSES.find((p) => p.id === id) ?? PURPOSES[0];
}

/** 説明書の最後の「準備OKと返事して」の行を外す（ほかの指示とぶつかるので） */
export function guideBody(guide) {
  return String(guide ?? "")
    .split("\n")
    .filter((line) => !line.startsWith("ここまでが説明書です"))
    .join("\n")
    .trimEnd();
}

function codeBlock(code) {
  return ["```js", String(code ?? "").trimEnd(), "```"].join("\n");
}

/** これまでの版を、1版1〜2行の年表にする（全部そのまま入れると長すぎるので） */
/** 今と違うエンジンのときのものか（記録がないものも古い扱い） */
function fromOldEngine(entry, engineVersion) {
  return !engineVersion || entry.engine !== engineVersion;
}

function engineTag(entry, engineVersion) {
  return fromOldEngine(entry, engineVersion) ? `［エンジン ${entry.engine || "不明"} のとき］` : "";
}

/** 古いエンジンのときの記録が混ざっているときに付ける注意 */
function oldEngineNote(engineVersion, what) {
  return `※ ［エンジン ○○ のとき］が付いた${what}は、今のエンジン（${engineVersion || "不明"}）より前、API のアップデート前の情報にもとづいている可能性があります。今はできるようになっていたり、やり方が変わっていたりするかもしれません。「# ゲーム制作の説明書（AI向け）」の内容が、いつも最新で正しい情報です。食い違うときは説明書に従ってください。`;
}

/** これまでの流れに、古いエンジンのときの版が入っているか */
export function timelineHasOld(history, engineVersion) {
  return history.some((h) => h.notes && fromOldEngine(h, engineVersion));
}

export function timelineText(history, engineVersion) {
  const lines = [];
  for (const h of history) {
    const n = h.notes;
    if (!n) continue;
    const head = `- ${engineTag(h, engineVersion)}ver ${h.ver ?? "?"}${n.prev !== null && n.prev !== undefined ? `（ver ${n.prev} から）` : ""}`;
    const parts = [];
    if (n.changes.length) parts.push(`変更: ${n.changes.join(" / ")}`);
    if (n.bugfixes?.length) parts.push(`バグ修正: ${n.bugfixes.join(" / ")}`);
    if (!parts.length) continue;
    lines.push(`${head}: ${parts.join("。")}`.slice(0, 600));
  }
  return lines.slice(-30).join("\n");
}

/**
 * 送る文章を組み立てる
 * @param {string} purposeId
 * @param {{
 *   values: Record<string, string>,
 *   guide: string,          // メンバーID入りの説明書
 *   assetsText: string,     // 素材一覧（なければ ""）
 *   code: string,           // 最新のコード
 *   ver: number | null,     // 最新のコードの ver
 *   nextVer: number,        // 次に AI が付ける ver（いちばん大きい ver + 1）
 *   history: { ver: number | null, code: string, notes: object | null }[], // 古い順
 *   requests: { text: string, summary?: string, ver?: number | null, engine?: string }[],
 *   engineVersion?: string, // 今のエンジンのバージョン
 *   revertTo?: { ver: number | null, code: string },
 * }} ctx
 * @returns {{ text: string, missing: string[], problems: string[] }}
 */
export function buildPrompt(purposeId, ctx) {
  const purpose = purposeById(purposeId);
  const v = ctx.values ?? {};
  const missing = visibleFields(purpose, v)
    .filter((f) => f.required && !String(v[f.key] ?? "").trim())
    .map((f) => f.label);
  const problems = [];
  const ver = ctx.ver ?? "?";
  const next = ctx.nextVer;
  const verRule = `game.js を出力するときは ver を ${next} にして、メモ（#GG-NOTES）も書いてください。`;
  const out = [];

  switch (purpose.id) {
    case "new":
      out.push(
        guideBody(ctx.guide),
        "",
        "ここまでが説明書です。",
        ...(ctx.assetsText ? ["", ctx.assetsText] : []),
        "",
        "---",
        "",
        "## 作りたいゲーム",
        "",
        String(v.idea ?? "").trim(),
        "",
        "上の説明書のルールを守って、このゲームの game.js（ver 1）を作ってください。",
      );
      break;

    case "bug":
      if (!ctx.code.trim())
        problems.push("まだコードがありません。先に「新しく作る」で作ってください。");
      out.push(
        `game.js（ver ${ver}）を動かしてみたら、思ったとおりに動きません。原因を考えて直してください。`,
        "",
        "## おかしいところ",
        String(v.problem ?? "").trim(),
      );
      if (String(v.expect ?? "").trim())
        out.push("", "## 本当はこうなってほしい", String(v.expect).trim());
      if (String(v.snapshot ?? "").trim()) out.push("", String(v.snapshot).trim());
      out.push(
        "",
        `直した game.js の全文を出力してください。${verRule}直したところはメモの「バグ修正」に書いてください。`,
      );
      break;

    case "unstable":
    case "newai": {
      // どちらも「説明書・これまでの流れ・できないこと・最新のコード」を渡して、1から始め直す。
      // 不安定のときは「この文章を正とする」を足す（前の会話の思い込みや抜け落ちを上書きさせる）
      if (!ctx.code.trim())
        problems.push("まだコードがありません。先に「新しく作る」で作ってください。");
      const timeline = timelineText(ctx.history, ctx.engineVersion);
      const timelineOld = timelineHasOld(ctx.history, ctx.engineVersion);
      // 今と違うエンジンのときに分かった「できない」には、先頭にそのときのバージョンを付ける
      // （開発者が機能を足して、今はできるようになっているかもしれないので）
      const cannot = (ctx.requests ?? [])
        .map((r) => {
          const what = r.summary || String(r.text).split("\n")[0];
          return `- ${engineTag(r, ctx.engineVersion)}${what}`.slice(0, 200);
        })
        .filter((t, i, a) => a.indexOf(t) === i);
      const hasOld = (ctx.requests ?? []).some((r) => fromOldEngine(r, ctx.engineVersion));
      if (purpose.id === "unstable") {
        out.push(
          "これまでの会話の内容と食い違うところがあれば、**この文章の内容を正しいもの**として扱ってください。",
          "",
        );
      }
      out.push(
        guideBody(ctx.guide),
        "",
        "ここまでが説明書です。",
        ...(ctx.assetsText ? ["", ctx.assetsText] : []),
        "",
        "---",
        "",
      );
      if (timeline) {
        out.push(
          "## これまでの流れ（ver ごとの変更と、そのときの私の意図）",
          "",
          "私が頼んだとき以外は、前に直してもらったところを元に戻したり、別のやり方に変えたりしないでください。",
          "",
          timeline,
          "",
          ...(timelineOld ? [oldEngineNote(ctx.engineVersion, "版の変更やバグ修正"), ""] : []),
        );
      }
      if (cannot.length) {
        out.push(
          "## これまでに「今のエンジンではできない」と分かったこと（作ろうとしないでください）",
          "",
          ...cannot,
          "",
          ...(hasOld
            ? [
                oldEngineNote(ctx.engineVersion, "もの") +
                  "説明書でできると書いてあることは作ってかまいません。",
                "",
              ]
            : []),
        );
      }
      out.push(`## 今の game.js（最新の ver ${ver}）`, "", codeBlock(ctx.code), "");
      const ask = String((purpose.id === "unstable" ? v.problem : v.wish) ?? "").trim();
      if (ask) {
        out.push(
          purpose.id === "unstable" ? "## 困っていること" : "## 続きでやりたいこと",
          "",
          ask,
          "",
          `上のことをふまえて直した game.js の全文を出力してください。${verRule}`,
        );
      } else {
        out.push(
          `まず内容を確認して「ver ${ver} から再開します。どう直しますか？」とだけ返事してください。次に ${verRule}`,
        );
      }
      break;
    }

    case "revert": {
      const to = ctx.revertTo;
      if (!to) {
        problems.push("戻る版を選んでください。");
        break;
      }
      out.push(
        `前の ver ${to.ver ?? "?"} のほうがよかったので、ver ${to.ver ?? "?"} から作り直します。今の最新（ver ${ver}）のコードは使いません。`,
        "",
        `## ver ${to.ver ?? "?"} の game.js`,
        "",
        codeBlock(to.code),
        "",
        "## ここからやりたいこと",
        String(v.wish ?? "").trim(),
        "",
        `このコードをもとに直した game.js の全文を出力してください。ver は ${next} にしてください（ver ${(to.ver ?? 0) + 1} ではありません）。メモの「前回のバージョン」は ${to.ver ?? "なし"} にしてください。`,
      );
      break;
    }

    case "assets":
      if (!ctx.assetsText)
        problems.push(
          "使える素材がありません。「🎨 素材エディタで素材を選ぶ」から、ライブラリの素材を取り込んでください。",
        );
      if (assetMode(v) === "tell") {
        out.push(
          ctx.assetsText || "## 素材一覧\n（まだありません）",
          "",
          "これからこのゲームで使える素材です。覚えておいてください。今は game.js を出力しないでください。",
          "コードの中で実際に使うときは、ゲーム制作の説明書の内容に従って使ってください。",
          "返事は次の形だけにしてください（素材リストのすべての素材を書く）。",
          "",
          "分かりました。次の素材を覚えました。",
          "- 素材名（素材ID）",
          "使いたいときは、素材名と一緒に教えてください。",
        );
        break;
      }
      out.push(
        ctx.assetsText || "## 素材一覧\n（まだありません）",
        "",
        "## 素材についてやりたいこと（素材名で書いています）",
        String(v.usage ?? "").trim(),
        "",
        `この素材を使うように game.js を直して、全文を出力してください。${verRule}`,
      );
      break;
  }
  return { text: out.join("\n").trim() + "\n", missing, problems };
}
