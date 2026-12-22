// 開発エディタ（プロンプトエディタ）: 今の状況を選ぶと、生徒が書くところだけを出し、
// 説明書・コード・素材の一覧・これまでの経緯などは自動で付けて、ChatGPT に送る文章を組み立てる。

import { BUILTIN_SE } from "./library.js";
import { assetFieldsText, controlsText, hideMeta, titleColors } from "./rules.js";

/**
 * 状況ごとの入力欄。type は textarea（既定）/ version（戻る版を選ぶ）/ snapshot（画面の状態を取り込む）/
 * check（チェックボックス。最初は入っていて、外すと値が "off" になる）
 * tip は補足の説明（欄の名前の横の ⓘ を押すと出る）。
 * required が付いた欄が空なら、コピーする前に知らせる。
 */
export const PURPOSES = [
  {
    id: "new",
    label: "新しく作る",
    hint: "作りたいゲームを書いて送る",
    detail: "作りたいゲームを書くと、説明書といっしょに1回で送れます",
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
    id: "assets",
    label: "素材に関する依頼",
    hint: "効果音などを入れてもらう",
    detail: "効果音などを入れてもらう。書かなければ、AIがゲームに合う素材を選ぶ",
    fields: [
      {
        key: "auto",
        type: "check",
        label: "足りない素材は、AIがライブラリから選ぶ",
        tip: "外すと、AIは「取り込んだ素材」だけを使います。",
      },
      {
        key: "usage",
        label: "素材をどう使う？（なくてもよい）",
        placeholder:
          "例: 星を取ったら「衝撃（ガラス・弱） 1」を鳴らす。空にすると、AIがゲームに合う素材を選びます",
      },
    ],
  },
  {
    id: "bug",
    label: "ゲームがバグった",
    hint: "思ったとおりに動かない",
    detail:
      "動くけれど思ったとおりにならないとき（何もないところで当たる・見えない・動かない など）",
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
      {
        key: "snapshot",
        type: "snapshot",
        label: "おかしな場面の画面の状態（なくてもよい）",
        tip: "ゲームを動かして、おかしな場面になったら押します。何が・どこにあるかがAIに伝わります。",
      },
    ],
  },
  {
    id: "unstable",
    label: "AIの出力が不安定になった",
    hint: "直したところが戻る・話が通じない",
    detail:
      "前に直したところが元に戻る・ルールを守らない・話が通じない、新しいチャットにしたら前の話を忘れていた、など",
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
    hint: "前の版から作り直したい",
    detail: "前の版のアイデアのほうがよかったので、その版から作り直したいとき",
    fields: [
      {
        key: "ver",
        type: "version",
        label: "戻る版",
        required: true,
        tip: "どの版がよかったか分からないときは、右上の「遊ぶ版」で試しに遊んで確かめられます。",
      },
      {
        key: "wish",
        label: "その版から何をしたい？",
        required: true,
        placeholder: "例: この版のまま、敵の数だけ増やしたい",
      },
    ],
  },
  {
    id: "newai",
    label: "新しいAIで途中から始める",
    hint: "別のチャットやAIで続きから",
    detail: "新しいチャットや別のAI（Gemini など）で、これまでの流れごと今の続きから作る",
    fields: [
      {
        key: "wish",
        label: "続きでやりたいこと（なくてもよい）",
        placeholder: "例: ボスを追加したい",
      },
    ],
  },
];

/** 今の入力で出す欄（showIf があれば、それが true のときだけ） */
export function visibleFields(purpose, values) {
  return purpose.fields.filter((f) => !f.showIf || f.showIf(values ?? {}));
}

export function purposeById(id) {
  return PURPOSES.find((p) => p.id === id) ?? PURPOSES[0];
}

/**
 * 説明書の本文。最後の「準備OKと返事して」の行を外す（ほかの指示とぶつかるので）。
 * withoutSample のときは「お手本」の章を外す（今のコードがお手本の代わりになるとき）
 */
export function guideBody(guide, { withoutSample = false } = {}) {
  let text = String(guide ?? "");
  if (withoutSample) text = text.replace(/\n## お手本[^\n]*\n[\s\S]*?(?=\n## |$)/, "\n");
  return text
    .split("\n")
    .filter((line) => !line.startsWith("ここまでが説明書です"))
    .join("\n")
    .replace(/(\n-{3,}\s*)+$/, "") // 前の説明書の終わりの区切り線
    .trimEnd();
}

/** AI に見せるコード。制作ページが管理する meta（名前・説明・色・作者・ver）は外す */
function codeBlock(code) {
  return ["```js", hideMeta(code).trimEnd(), "```"].join("\n");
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
  return `※ ［エンジン ○○ のとき］が付いた${what}は、今のエンジン（${engineVersion || "不明"}）になる前の記録です。今は、できることややり方が変わっているかもしれません。上の説明書と食い違うときは、説明書に従ってください。`;
}

/** これまでの流れに、古いエンジンのときの版が入っているか */
export function timelineHasOld(history, engineVersion) {
  return history.some((h) => h.notes && fromOldEngine(h, engineVersion));
}

export function timelineText(history, engineVersion) {
  const lines = [];
  let prevVer = null;
  for (const h of history) {
    const n = h.notes;
    if (!n) continue;
    // 版の番号（ver）は AI に見せない。前の版に戻して作り直した版だけ、そう書く
    const back = n.prev !== null && n.prev !== undefined && prevVer !== null && n.prev !== prevVer;
    prevVer = h.ver ?? prevVer;
    const head = `- ${engineTag(h, engineVersion)}${back ? "（ここで、もっと前の版に戻して作り直した）" : ""}`;
    const parts = [];
    if (n.changes.length) parts.push(`変更: ${n.changes.join(" / ")}`);
    if (n.bugfixes?.length) parts.push(`バグ修正: ${n.bugfixes.join(" / ")}`);
    if (!parts.length) continue;
    lines.push(`${head}${parts.join("。")}`.slice(0, 600));
  }
  return lines.slice(-30).join("\n");
}

/** オリジナル素材の書き方と、今の割り当て（assetVer と standIns） */
function assetRules(assets = { ver: 1, standIns: {} }) {
  return [
    "## 自分の素材（オリジナル素材）の決まり",
    "",
    "今の割り当ては次のとおりです。game.js の `gameId` の下に、この2つの項目を書いてください。",
    "",
    "```js",
    assetFieldsText(assets).trimEnd(),
    "```",
    "",
    "- 「自分の素材」は、`se-mine-〇〇` のような素材ID を、コードにそのまま書いて使う。",
    "- `standIns` には、私が取り込んだ自分の素材が全部書いてある。左の素材ID は足したり消したりしない（使っていなくても残す）。",
    "- 右は、提出した作品での代わり。自分の素材のファイルは、提出した作品には入らないため。効果音と BGM は素材ID、背景は色（`#7b3fe4` のような形）か素材ID、アイコンは絵文字1つか色か素材ID。`null` は無音という意味で、効果音と BGM だけに使える（画像には必ず色・絵文字・素材ID を書く）。",
    `- コードで使う自分の素材の代わりが、初期値（音は \`null\`、背景は \`#ffffff\`、アイコンは \`#000000\`）のままなら、仮のものでよいので、場面に合う代わりを書く。背景は合う色、アイコンは似た絵文字、効果音は似た音にする。効果音には、内蔵の音（${Object.keys(BUILTIN_SE).join("・")}）も使える。合う音がなければ \`null\` のままにする。`,
    "- 初期値でない代わりは、私が頼んだとき以外は変えない。",
    "- `assetVer` は、上の数字をそのまま写す（自分で増やしたり変えたりしない）。",
    "- 画像を使うときは `w` と `h` を必ず書く（代わりの素材と大きさが違っても、同じ大きさで出るように）。",
  ];
}

const showAsset = ({ id, name }) => `"${id}"（${name}）`;

/**
 * 取り込みの変更を AI に知らせる文章。なければ ""
 * @param {{ added: { id: string, name: string }[], removed: { id: string, name: string }[] }} changes
 */
export function assetChangesText({ added, removed }) {
  if (!added.length && !removed.length) return "";
  return [
    "## 使える素材の変更",
    "",
    ...added.map((a) => `- 新しく使えるようになった: ${showAsset(a)}`),
    ...removed.map((a) => `- 使わないことにした: ${showAsset(a)}`),
    ...(added.length
      ? [
          "",
          "新しい素材は、名前と素材ID を覚えておいてください。使う場面は、あとで素材名で頼みます（頼むまでは使わない）。",
        ]
      : []),
  ].join("\n");
}

/**
 * 素材エディタで確定した入れ替えを頼む文章。なければ ""
 * @param {{ from: { id: string, name: string }, to: { id: string, name: string }, where: string }[]} swaps
 */
export function swapsText(swaps) {
  if (!swaps?.length) return "";
  return [
    "## 入れ替えてほしい素材",
    "",
    ...swaps.map(({ from, to, where }) =>
      where
        ? `- ${showAsset(from)} を ${showAsset(to)} に書きかえる。次の場面だけ（ほかの場面はそのまま）: ${where}`
        : `- ${showAsset(from)} を、使っているところ全部で ${showAsset(to)} に書きかえる`,
    ),
    ...(swaps.length > 1
      ? [
          "",
          "今のコードを見て、全部を同時に入れ替えてください（入れ替えたあとの素材を、もう一度入れ替えない）。",
        ]
      : []),
  ].join("\n");
}

/**
 * 素材エディタで確定した変更を AI に伝える文章。
 * 入れ替え（swapsText）があるときと、blocked（貼り付けを止めたあと）のときは、コードを出してもらう
 * @param {{ ver: number, standIns: Record<string, string | null> }} assets
 */
export function buildAssetSyncPrompt(
  assets,
  { assetsText = "", changesText = "", swapsText = "", blocked = false } = {},
) {
  const code = "game.js の全文を、メモ（#GG-NOTES）付きで1つのコードブロックで出力してください。";
  const set = "`assetVer` と `standIns` を、上の内容に置きかえる（項目がなければ足す）。";
  let intro;
  let ask;
  if (blocked) {
    intro =
      "あなたが最後に出した game.js は、素材の割り当てが古いままでした。制作ページで素材を変えたので、今の内容に直して、もう一度出してください。";
    ask = [
      `- あなたが最後に出した game.js の ${set}`,
      ...(swapsText
        ? ["- 「入れ替えてほしい素材」のとおりに入れ替える（もう入れ替えたものは、そのまま）。"]
        : []),
      "- ほかの部分とメモは、最後に出したときのまま変えない。",
      "",
      code,
    ];
  } else if (swapsText) {
    intro =
      "制作ページで、素材を変えました。あなたが最後に出した game.js を、下の内容に直してください。";
    ask = [
      `- ${set}`,
      "- 「入れ替えてほしい素材」のとおりに入れ替える。",
      "- ほかの部分は変えない。",
      "",
      code,
    ];
  } else {
    intro =
      "制作ページで、素材を変えました。次に game.js を出すときから、下の割り当てを使ってください。";
    ask = ["今はまだコードを出さないでください。「わかりました」とだけ返事をしてください。"];
  }
  return (
    [
      intro,
      "",
      ...(changesText ? [changesText, ""] : []),
      ...(assetsText ? [assetsText, ""] : []),
      ...assetRules(assets),
      "",
      ...(swapsText ? [swapsText, ""] : []),
      "## お願い",
      "",
      ...ask,
    ].join("\n") + "\n"
  );
}

/**
 * 送る文章を組み立てる
 * @param {string} purposeId
 * @param {{
 *   values: Record<string, string>,
 *   guide: string,          // メンバーID入りの説明書
 *   assetsText: string,     // この作品に取り込んだ素材の一覧（なければ ""）
 *   catalogText: string,    // ライブラリの全素材の一覧（素材に関する依頼で使う。なければ ""）
 *   assets?: { ver: number, standIns: Record<string, string | null> }, // 今の素材の割り当て（素材に関する依頼で使う）
 *   swapsText?: string,     // 確定したのに、まだコードに入っていない入れ替え（なければ ""）
 *   code: string,           // 最新のコード
 *   codeParses?: boolean,   // 最新のコードに文法エラーがない（不安定・新しいAIで、お手本を省く）
 *   ver: number | null,     // 最新のコードの ver（制作ページだけが数える。AI に送る文章には出さない）
 *   newGameId?: string,     // 「新しく作る」で AI に渡す作品ID（制作ページが先に作る）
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
  // どの状況でも最後は「全文をメモ付きで」。後ろに状況ごとの一言を足す
  const answer = (extra = "") =>
    `game.js の全文を、メモ（#GG-NOTES）付きで1つのコードブロックで出力してください。${extra}`;
  // 説明書のあとに置く区切り（ここから先が今回のお願い）
  const afterGuide = ["", "---", "", "ここまでが説明書です。ここからが今回のお願いです。", ""];
  const out = [];

  switch (purpose.id) {
    case "new":
      // 並び: 説明書 → 区切り → この作品の情報（写す値）→ 作りたいゲーム → お願い（1回目だけの決まり）
      out.push(
        guideBody(ctx.guide),
        ...afterGuide,
        "## この作品の情報",
        "",
        `- 作品ID（gameId）: "${ctx.newGameId ?? ""}"（このまま写す）`,
        "",
        "## 作りたいゲーム",
        "",
        String(v.idea ?? "").trim(),
        "",
        "## お願い",
        "",
        "上の説明書のルールを守って、このゲームの game.js を作ってください。",
        "- 1回目なので、メモの「変更点」と「バグ修正」は「なし」にしてください（「メッセージ」と「改善案」は、あれば書く）。",
        "- 素材はまだないので、絵文字・図形・内蔵の効果音で作ってください。",
        "- はじめて game.js を出すときだけ、メモのすぐ下（`GG.defineGame` の前）に、次の形のコメントを書いてください（先に `#GG-REQUEST` で答えたときは、そのあと最初に出す game.js に書く）。制作ページが読み取って、タイトル画面に使います。その次の game.js からは書かないでください。",
        "",
        "```js",
        "/* #GG-SETUP",
        "title: ゲームの内容から決めたタイトル",
        "slug: タイトルを英語にした短い名前（半角の英小文字と - だけ。2〜21文字。例 cat-fish）",
        `colorTop: タイトル画面の背景の、上の色（#rrggbb）`,
        `colorBottom: 下の色（#rrggbb）`,
        "*/",
        "```",
        "",
        "2色は、上から下へのグラデーションになります。ゲームの雰囲気に合い、白い文字が読みやすい色にしてください。",
      );
      break;

    case "bug": {
      if (!ctx.code.trim())
        problems.push("まだコードがありません。先に「新しく作る」で作ってください。");
      const expect = String(v.expect ?? "").trim();
      const snapshot = String(v.snapshot ?? "").trim();
      out.push(
        "あなたが最後に出した game.js を動かしてみたら、思ったとおりに動きません。原因を考えて直してください。",
        "",
        "## おかしいところ",
        "",
        String(v.problem ?? "").trim(),
        ...(expect ? ["", "## 本当はこうなってほしい", "", expect] : []),
        ...(snapshot ? ["", snapshot] : []),
        "",
        "## お願い",
        "",
        answer(
          "直したところはメモの「バグ修正」に書いてください。上の「おかしいところ」に関係ない部分は変えないでください。",
        ),
      );
      break;
    }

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
          "これまでの会話と、この文章の内容が食い違うときは、**この文章のほうが正しい**ものとして扱ってください。",
          "",
        );
      }
      out.push(
        // 今のコードが文法どおりなら、それが書き方の見本になるので、お手本は省いて短くする
        guideBody(ctx.guide, { withoutSample: Boolean(ctx.codeParses) }),
        ...afterGuide,
        purpose.id === "unstable"
          ? "これまでの会話で話がうまく通じなくなったので、今の状態をまとめ直して渡します。会話に出てきた古いコードは使わず、下の「今の game.js（最新）」をもとにしてください。"
          : "別のチャットで作っていたゲームの続きを、ここから作ります。これまでの流れと今のコードを渡します。",
        "",
        ...(ctx.assetsText ? [ctx.assetsText, ""] : []),
        ...(ctx.swapsText
          ? [ctx.swapsText, "", "これは、次に game.js を出すときに一緒に行ってください。", ""]
          : []),
      );
      if (timeline) {
        out.push(
          "## これまでの流れ（古い順。版ごとの変更と、そのときの私の意図）",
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
      out.push("## 今の game.js（最新）", "", codeBlock(ctx.code), "");
      const ask = String((purpose.id === "unstable" ? v.problem : v.wish) ?? "").trim();
      if (ask) {
        out.push(
          purpose.id === "unstable" ? "## 困っていること" : "## 続きでやりたいこと",
          "",
          ask,
          "",
          "## お願い",
          "",
          (purpose.id === "unstable"
            ? "上の「今の game.js（最新）」をもとに、「困っていること」を直してください。"
            : "上の「今の game.js（最新）」をもとに、「続きでやりたいこと」を作ってください。") +
            answer(
              "おかしかったところを直した分はメモの「バグ修正」に、それ以外に変えた分は「変更点」に書いてください。",
            ),
        );
      } else {
        out.push(
          "## お願い",
          "",
          `今はまだコードを出さないでください。内容を読んだら「今のコードから再開します。どう直しますか？」とだけ返事してください。そのあと私が頼んだら、いちばん新しい game.js（1回目は上の「今の game.js（最新）」）をもとに直し、${answer()}`,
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
        "前の版のほうがよかったので、その版から作り直します。今の最新のコードは使いません。",
        "",
        "## 戻る版の game.js",
        "",
        codeBlock(to.code),
        "",
        "## ここからやりたいこと",
        "",
        String(v.wish ?? "").trim(),
        "",
        "## お願い",
        "",
        `上の戻る版のコードをもとに作ってください。${answer("メモの「変更点」には、この版からの変更を書いてください。")}`,
      );
      break;
    }

    case "assets": {
      if (!ctx.catalogText)
        problems.push("素材ライブラリを読み込めませんでした。ページを再読み込みしてください。");
      if (!ctx.code.trim())
        problems.push("まだコードがありません。先に「新しく作る」で作ってください。");
      // チェックを外したら、取り込んだ素材だけを渡して、それだけを使わせる
      const auto = v.auto !== "off";
      if (!auto && ctx.catalogText && !ctx.assetsText)
        problems.push(
          "取り込んだ素材がまだありません。「🎨 素材エディタを開く」から取り込むか、「足りない素材は、AIがライブラリから選ぶ」にチェックを入れてください。",
        );
      const usage = String(v.usage ?? "").trim();
      const both = auto && Boolean(ctx.assetsText);
      out.push(
        `あなたが最後に出した game.js に、素材（効果音など）を入れたいです。使${auto ? "える" : "ってよい"}素材の一覧を渡します。`,
        "",
        ...(auto ? [ctx.catalogText, ""] : []),
        ...(ctx.assetsText ? [ctx.assetsText, ""] : []),
        ...assetRules(ctx.assets),
        "",
        ...(ctx.swapsText ? [ctx.swapsText, ""] : []),
        "## 素材についてやりたいこと",
        "",
        usage ||
          "このゲームに合う素材を、上の一覧から名前を見て選び、合う場面で使ってください。効果音は鳴らしすぎず、操作したときやイベントが起きたときを中心にしてください。",
        "",
        "## お願い",
        "",
        ...(both
          ? [
              "「このゲームに取り込んだ素材」を優先して使ってください。それだけでは足りないときは、「素材一覧（素材ライブラリ）」から選んで足してください。",
            ]
          : []),
        auto
          ? "上の一覧にない素材IDは使わないでください（番号付きの素材は、一覧にある範囲の番号だけ使えます）。"
          : "素材は「このゲームに取り込んだ素材」にあるものだけを使ってください。ほかの素材IDは使わないでください。合う素材がない場面には素材を足さず、どんな素材が足りないかをメモの「メッセージ」に書いてください。",
        answer("使った素材は、メモの「変更点」に素材名で書いてください。"),
      );
      break;
    }
  }
  return { text: out.join("\n").trim() + "\n", missing, problems };
}

/**
 * サムネイル（名前・説明・色）だけを直してもらう文章。答えは #GG-SETUP の形で返る
 * @param {{ title: string, howToPlay: string, colorTop: string, colorBottom: string, controls: string }} meta 今の値
 * @param {string} wish 直してほしいこと（空なら、説明を書いてもらう・見直してもらう）
 */
export function buildThumbPrompt(meta, wish) {
  const [top, bottom] = titleColors(meta.colorTop, meta.colorBottom);
  return (
    [
      "今作っているゲームの、タイトル画面（名前・説明・背景の色）だけを直したいです。ゲームのコードは変えないので、game.js は出さないでください。",
      "",
      "## 今のタイトル画面",
      "",
      `- 名前: ${meta.title || "（まだない）"}`,
      `- 説明: ${meta.howToPlay.replace(/\n/g, " ") || "（まだない）"}`,
      `- 背景の色: 上 ${top}、下 ${bottom}（上から下へのグラデーション）`,
      `- 使う操作: ${controlsText(meta.controls)}`,
      "",
      "## 直してほしいこと",
      "",
      String(wish ?? "").trim() ||
        (meta.howToPlay
          ? "説明を、はじめて遊ぶ人にもっと分かりやすくしてください。"
          : "説明を書いてください。"),
      "",
      "## お願い",
      "",
      "次の形の **1つのコードブロック** だけを出力してください。直さない項目の行は書かないでください。",
      "",
      "```text",
      "#GG-SETUP",
      "title: 名前",
      "howToPlay: 説明",
      "colorTop: 上の色（#rrggbb）",
      "colorBottom: 下の色（#rrggbb）",
      "```",
      "",
      "- 説明は、何をどう操作して、何をめざすのかが分かる1文にする（60文字まで）。上の「使う操作」だけを書き、「スペース」「シフト」のようにキーの名前で書く（「Aボタン」とは書かない）。",
      "- 色は2つとも書く。白い文字が読みやすい色にする。",
    ].join("\n") + "\n"
  );
}
