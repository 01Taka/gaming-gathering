// 開発エディタ（プロンプトエディタ）: 今の状況を選ぶと、生徒が書くところだけを出し、
// 説明書・コード・素材の一覧・これまでの経緯などは自動で付けて、ChatGPT に送る文章を組み立てる。

import {
  assetFieldsText,
  BUILTIN_SE,
  CONTROL_NAMES,
  type ControlIcon,
  controlItems,
  type GameAssets,
  hideMeta,
  readMeta,
} from "../../packages/shared/src/index.ts";
import type { FormValues, HistoryItem, SavedRequest } from "./db.ts";

/** 状況ごとの入力欄 */
export type Field = {
  key: string;
  label: string;
  /** 既定は textarea。check は最初は入っていて、外すと値が "off" になる */
  type?: "version" | "record" | "check";
  /** 空なら、コピーする前に知らせる */
  required?: boolean;
  placeholder?: string;
  /** 補足の説明（欄の名前の横の ⓘ を押すと出る） */
  tip?: string;
};

export type Purpose = {
  id: "new" | "chat" | "assets" | "bug" | "unstable" | "revert" | "newai";
  label: string;
  hint: string;
  detail: string;
  fields: Field[];
};

/** 送る文章に入れる、素材の理想の状態 */
export type AssetState = GameAssets & {
  /** 自分で選んだ代わりのうち、初期値と同じもの（AI が仮の代わりで埋めないように伝える） */
  fixed: string[];
};

type NamedAsset = { id: string; name: string };
type Swap = { from: NamedAsset; to: NamedAsset };

/** 送る文章の材料 */
export type PromptContext = {
  values: FormValues;
  /** 作品ID入りの説明書 */
  guide: string;
  /** この作品に取り込んだ素材の一覧（なければ ""） */
  assetsText: string;
  /** ライブラリの全素材の一覧（素材に関する依頼で使う。なければ ""） */
  catalogText: string;
  /** 今のコードの素材（素材に関する依頼で使う） */
  assets?: AssetState;
  /** まだコードに入っていない素材の変更がある（あいだは、素材に関する依頼を送れない） */
  assetsPending?: boolean;
  /** 最新のコード */
  code: string;
  /** 最新のコードに文法エラーがない（不安定・新しいAIで、お手本を省く） */
  codeParses?: boolean;
  /** 「新しく作る」で AI に渡す作品ID（制作ページが先に作る） */
  newGameId?: string;
  /** 古い順 */
  history: Version[];
  requests: SavedRequest[];
  /** 今のエンジンのバージョン */
  engineVersion?: string;
  revertTo?: { code: string };
  /** 遊んだときの、直前10秒の記録（バグった）。なければ "" */
  record?: string;
};
type Version = Pick<HistoryItem, "ver" | "notes" | "engine">;

export const PURPOSES: Purpose[] = [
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
  // 文章は作らず、作ったときのチャットに続けて書けばよいことを伝える（DevEditor.tsx の ChatGuide）
  {
    id: "chat",
    label: "変えたい・足したい",
    hint: "作ったときのチャットに続けて書く",
    detail:
      "文章をコピーしなくても、作ったときのチャットに、変えたいところを続けて書けば直してもらえます",
    fields: [],
  },
  {
    id: "assets",
    label: "素材に関する依頼",
    hint: "効果音やBGMを入れてもらう",
    detail: "効果音やBGMを入れてもらう。書かなければ、AIがゲームに合う素材を選ぶ",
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
          "例: 星を取ったら「衝撃（ガラス・弱） 1」を鳴らす。「ジャンプ」の代わりを「コイン」にする。空にすると、AIがゲームに合う素材を選びます",
      },
    ],
  },
  {
    id: "bug",
    label: "ゲームがバグった",
    hint: "敵が見えない・音がズレる など",
    detail:
      "動くけれど思ったとおりにならないとき（敵が見えない・何もないところで当たる・音がズレる など）。直前10秒の記録を付けて、AIが原因を調べやすくする",
    fields: [
      {
        key: "problem",
        label: "何が起きた？",
        required: true,
        placeholder: "例: 敵が出てこないのに、ダメージを受ける",
      },
      {
        key: "record",
        type: "record",
        label: "直前10秒の記録",
        tip: "ゲームの外を押したか、ゲームが終わった瞬間から、さかのぼった10秒です。物の位置・当たった瞬間・鳴らした音などが、AIに伝わります。",
      },
    ],
  },
  {
    id: "unstable",
    label: "AIの出力が不安定になった",
    hint: "言うことを聞かない・直したバグが戻る",
    detail:
      "AIが言うことを聞かない・直したバグがまた出る・話が通じない、新しいチャットにしたら前の話を忘れていた、など",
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
        tip: "どの版がよかったか分からないときは、「遊ぶ版」で試しに遊んで確かめられます。",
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

export function purposeById(id: string): Purpose {
  return PURPOSES.find((p) => p.id === id) ?? PURPOSES[0];
}

/**
 * 説明書の本文。最後の「準備OKと返事して」の行を外す（ほかの指示とぶつかるので）。
 * withoutSample のときは「お手本」の章を外す（今のコードがお手本の代わりになるとき）
 */
export function guideBody(guide: string, { withoutSample = false } = {}): string {
  let text = guide;
  if (withoutSample) text = text.replace(/\n## お手本[^\n]*\n[\s\S]*?(?=\n## |$)/, "\n");
  return text
    .split("\n")
    .filter((line) => !line.startsWith("ここまでが説明書です"))
    .join("\n")
    .replace(/(\n-{3,}\s*)+$/, "") // 前の説明書の終わりの区切り線
    .trimEnd();
}

/** AI に見せるコード。制作ページが管理する meta（名前・説明・作者・ver）は外す */
function codeBlock(code: string) {
  return ["```js", hideMeta(code).trimEnd(), "```"].join("\n");
}

/** 今と違うエンジンのときのものか（記録がないものも古い扱い） */
function fromOldEngine(entry: { engine?: string }, engineVersion?: string) {
  return !engineVersion || entry.engine !== engineVersion;
}

function engineTag(entry: { engine?: string }, engineVersion?: string) {
  return fromOldEngine(entry, engineVersion) ? `［エンジン ${entry.engine || "不明"} のとき］` : "";
}

/** 古いエンジンのときの記録が混ざっているときに付ける注意 */
function oldEngineNote(engineVersion: string | undefined, what: string) {
  return `※ ［エンジン ○○ のとき］が付いた${what}は、今のエンジン（${engineVersion || "不明"}）になる前の記録です。今は、できることややり方が変わっているかもしれません。上の説明書と食い違うときは、説明書に従ってください。`;
}

/** これまでの流れに、古いエンジンのときの版が入っているか */
export function timelineHasOld(history: Version[], engineVersion?: string) {
  return history.some((h) => h.notes && fromOldEngine(h, engineVersion));
}

/** これまでの版を、1版1〜2行の年表にする（全部そのまま入れると長すぎるので） */
export function timelineText(history: Version[], engineVersion?: string): string {
  const lines: string[] = [];
  let prevVer: number | null = null;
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

/**
 * 版のメモの「改善案」にある、一部だけできずに妥協したこと（古い順。同じものは1回だけ）。
 * 頼みの中心ができなかったときの答え（requests）と違い、メモにしか残らない
 */
export function compromisesText(history: Version[], engineVersion?: string): string {
  const seen = new Map<string, string>();
  for (const h of history) {
    for (const idea of h.notes?.ideas ?? []) {
      // 「ほしい機能」は開発者に向けたものなので、引きつがない
      const text = idea
        .split("\n")
        .filter((line) => !/^ほしい機能\s*[:：]/.test(line.trim()))
        .join(" / ");
      const key = text.replace(/\s/g, "");
      if (key) seen.set(key, `- ${engineTag(h, engineVersion)}${text}`.slice(0, 200));
    }
  }
  return [...seen.values()].slice(-10).join("\n");
}

const NO_ASSETS: AssetState = { imports: [], standIns: {}, fixed: [] };

/** この作品の素材（imports と standIns）の書き方と、理想の状態 */
function assetRules({ imports, standIns, fixed } = NO_ASSETS) {
  const builtins = Object.entries(BUILTIN_SE)
    .map(([id, name]) => `${id}（${name}）`)
    .join("・");
  return [
    "## 素材の決まり",
    "",
    "このゲームの素材は、次の状態にします。game.js の `gameId` の下に、この2つの項目をこのとおりに書いてください（ここにない素材ID が書いてあれば消す）。",
    "",
    "```js",
    assetFieldsText({ imports, standIns }).trimEnd(),
    "```",
    "",
    "- `imports` は、私が素材ライブラリから取り込んだ素材。`standIns` の左は、私が自分で用意した素材（自分の素材）。どちらも使っていなくても残す。ライブラリの素材を新しく使ったら、`imports` に足す。",
    "- 自分の素材は、`se-mine-〇〇` のような素材ID を、コードにそのまま書いて使う。",
    "- `standIns` の右は、提出した作品での代わり。自分の素材のファイルは、提出した作品には入らないため。効果音と BGM は素材ID、背景は色（`#7b3fe4` のような形）か素材ID、アイコンは絵文字1つか色か素材ID。`null` は無音という意味で、効果音と BGM だけに使える（画像には必ず色・絵文字・素材ID を書く）。",
    `- コードで使う自分の素材の代わりが、初期値（音は \`null\`、背景は \`#ffffff\`、アイコンは \`#000000\`）のままなら、仮のものでよいので、場面に合う代わりを書く。背景は合う色、アイコンは似た絵文字、効果音は似た音にする。効果音には、内蔵の音（${builtins}）も使える。合う音がなければ \`null\` のままにする。`,
    ...(fixed.length
      ? [
          `- ただし、次の代わりは私が選んだので、上のとおりにする（初期値でも変えない）: ${fixed.map((id) => `\`${id}\``).join("、")}`,
        ]
      : []),
    "- 初期値でない代わりは、私が頼んだとき以外は変えない。",
    "- 画像を使うときは `w` と `h` を必ず書く（代わりの素材と大きさが違っても、同じ大きさで出るように）。",
  ];
}

const usesAssets = ({ imports, standIns } = NO_ASSETS) =>
  imports.length > 0 || Object.keys(standIns).length > 0;

const showAsset = ({ id, name }: NamedAsset) => `"${id}"（${name}）`;

/** 入れ替えを頼む文章。何度送っても同じ結果になる書き方にする。なければ "" */
export function swapsText(swaps: Swap[]): string {
  if (!swaps.length) return "";
  return [
    "## 入れ替えてほしい素材",
    "",
    ...swaps.map(
      ({ from, to }) =>
        `- ${showAsset(from)} を、使っているところ全部で ${showAsset(to)} に書きかえる`,
    ),
    "",
    "もう入れ替えてあるものは、そのままにしてください。",
    ...(swaps.length > 1
      ? ["全部を同時に入れ替えてください（入れ替えたあとの素材を、もう一度入れ替えない）。"]
      : []),
  ].join("\n");
}

/**
 * 素材エディタの変更をコードに入れてもらう文章。差分ではなく理想の状態（assets）を全部書くので、いつ何度送ってもよい。
 * wish はついでに頼みたいこと
 */
export function buildAssetSyncPrompt(
  assets: AssetState,
  {
    assetsText = "",
    swapsText = "",
    wish = "",
  }: { assetsText?: string; swapsText?: string; wish?: string } = {},
): string {
  wish = wish.trim();
  return (
    [
      "あなたが最後に出した game.js を、下の素材の状態に合わせて、出し直してください。",
      "",
      ...(assetsText ? [assetsText, ""] : []),
      ...assetRules(assets),
      "",
      ...(swapsText ? [swapsText, ""] : []),
      ...(wish ? ["## 一緒に頼みたいこと", "", wish, ""] : []),
      "## お願い",
      "",
      `- \`imports\` と \`standIns\` を、上の内容に合わせる${swapsText ? "。「入れ替えてほしい素材」のとおりに入れ替える" : ""}。もう合っているところは、そのまま。`,
      ...(wish ? ["- 「一緒に頼みたいこと」を行う。"] : []),
      "- 取り込んだだけの素材は、私が頼むまで使わない。",
      "- ほかの部分は変えない。",
      "",
      "変えるところが少なくても、今すぐ game.js の全文を、メモ（#GG-NOTES）付きで1つのコードブロックで出力してください。",
    ].join("\n") + "\n"
  );
}

export type BuiltPrompt = {
  text: string;
  /** 書いていない、書かないといけない欄の名前 */
  missing: string[];
  /** 送っても意味がないわけ（あるあいだはコピーできない） */
  problems: string[];
};

/** 送る文章を組み立てる */
export function buildPrompt(purposeId: string, ctx: PromptContext): BuiltPrompt {
  const purpose = purposeById(purposeId);
  const v = ctx.values;
  const missing = purpose.fields
    .filter((f) => f.required && !String(v[f.key] ?? "").trim())
    .map((f) => f.label);
  const problems: string[] = [];
  // どの状況でも最後は「全文をメモ付きで」。後ろに状況ごとの一言を足す
  const answer = (extra = "") =>
    `game.js の全文を、メモ（#GG-NOTES）付きで1つのコードブロックで出力してください。${extra}`;
  // 説明書のあとに置く区切り（ここから先が今回のお願い）
  const afterGuide = ["", "---", "", "ここまでが説明書です。ここからが今回のお願いです。", ""];
  const out: string[] = [];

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
        "- 1回目なので、メモの「変更点」と「バグ修正」は「なし」にしてください。",
        "- 素材はまだありません。",
        "- はじめて game.js を出すときだけ、メモのすぐ下（`GG.defineGame` の前）に、次の形のコメントを書いてください。制作ページが読み取って、タイトル画面に使います。その次の game.js からは書かないでください。",
        "",
        "```js",
        "/* #GG-SETUP",
        "title: ゲームの内容から決めたタイトル",
        "slug: タイトルを英語にした短い名前（半角の英小文字と - だけ。2〜21文字。例 cat-fish）",
        "*/",
        "```",
      );
      break;

    case "bug": {
      if (!ctx.code.trim())
        problems.push("まだコードがありません。先に「新しく作る」で作ってください。");
      out.push(
        "あなたが最後に出した game.js を動かしてみたら、思ったとおりに動きません。原因を調べて直してください。",
        "",
        "私はプログラミング初心者です。「起きたこと」は、私が遊んで見たままを書いたものです。そう見えたことは事実として扱ってください。ただし、原因についての私の考えや言葉の使い方は、間違っているかもしれません。",
        "",
        "## 起きたこと",
        "",
        String(v.problem ?? "").trim(),
        "",
        ...(ctx.record ? [ctx.record, ""] : []),
        "## お願い",
        "",
        ...(ctx.record
          ? [
              "- すぐに直さず、まず記録とコードから原因をしぼってください。私が書いた原因を、そのまま信じないでください。",
              "- 記録に手がかりがないときは、決めつけずに、いちばんありそうな原因を直してください。",
            ]
          : [
              "- すぐに直さず、まずコードから原因をしぼってください。私が書いた原因を、そのまま信じないでください。",
              "- 原因がはっきりしないときは、決めつけずに、いちばんありそうな原因を直してください。",
            ]),
        "- コードブロックの前に、原因を1〜2行で、やさしい言葉で説明してください。私の説明と違っていたら、どこが違ったかも教えてください。原因がはっきりしないときは、遊んで確かめるところも教えてください。",
        "- 「起きたこと」に関係ない部分は変えないでください。",
        "",
        answer("直したところはメモの「バグ修正」に書いてください。"),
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
        // 素材の決まりは説明書にないので、素材を使う作品のときだけ付ける
        ...(usesAssets(ctx.assets) ? [...assetRules(ctx.assets), ""] : []),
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
      const compromises = compromisesText(ctx.history, ctx.engineVersion);
      if (compromises) {
        out.push(
          "## これまでに、一部だけできなくて、かわりの作り方にしたこと",
          "",
          compromises,
          "",
          ...(compromises.includes("［エンジン ")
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
      if (ctx.assetsPending)
        problems.push("この依頼は、下に出ている素材の変更がゲームに入ってから送れます。");
      else if (!auto && ctx.catalogText && !ctx.assetsText)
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

/** サムネイルの修正依頼だと見分ける目印 */
export const THUMB_MARK = "## 今の #GG-SETUP";

/**
 * サムネイル（名前・説明・操作の説明）だけを直してもらう文章。答えは #GG-SETUP の形で返る。
 * ゲームを作った会話の続きでも、新しい会話でも同じ結果になるよう、必要なものを全部入れて、会話の前の内容は使わせない
 * wish は直してほしいこと（空なら、説明を書いてもらう・見直してもらう）。locked の操作の説明は変えさせない
 */
export function buildThumbPrompt(
  code: string,
  wish = "",
  locked: readonly ControlIcon[] = [],
): string {
  const { title, description, controls } = readMeta(code);
  const how = description.replace(/\s*\n\s*/g, " ");
  const all = controlItems(controls);
  const items = all.filter(({ icon }) => !locked.includes(icon));
  const fixed = all.filter(({ icon }) => locked.includes(icon));
  const lines = ["title", "description", ...items.map(({ icon }) => icon)];
  const keep = items.length ? "名前と操作の説明" : "名前";
  return (
    [
      "下のゲームのタイトル画面に出す、名前（title）・説明（description）・操作の説明だけを直してください。ゲームのコードは変えないので、game.js は出さないでください。",
      "",
      "この会話の前のほうに、ほかの game.js や #GG-SETUP があっても使わないでください。この文章に書いてあるコードと値だけをもとにしてください。",
      "",
      "## 今のゲームのコード",
      "",
      codeBlock(code),
      "",
      THUMB_MARK,
      "",
      "```text",
      "#GG-SETUP",
      `title: ${title}`,
      `description: ${how}`,
      ...items.map(({ icon, text }) => `${icon}: ${text}`),
      "```",
      "",
      ...(items.length
        ? [
            `${items.map(({ icon }) => `${icon}（${CONTROL_NAMES[icon]}）`).join("・")} の行は、その操作で何をするかの説明です。説明（description）の下に、操作のアイコンと並べて出ます。`,
          ]
        : []),
      ...fixed.map(
        ({ icon, text }) => `${CONTROL_NAMES[icon]}の説明は「${text}」のまま変えません。`,
      ),
      "",
      "## 直してほしいこと",
      "",
      wish.trim() ||
        (how
          ? `説明を、はじめて遊ぶ人にもっと分かりやすくしてください。${keep}は変えないでください。`
          : `説明がまだないので、書いてください。${keep}は変えないでください。`),
      "",
      "## お願い",
      "",
      "直したあとの #GG-SETUP を、次の形の **1つのコードブロック** だけで出力してください。前置きや解説は書かないでください。",
      "",
      "```text",
      "#GG-SETUP",
      "title: 名前",
      "description: 説明",
      ...items.map(({ icon }) => `${icon}: 操作の説明`),
      "```",
      "",
      `- ${lines.length}行とも必ず書く。直さない項目は、今の値を1文字も変えずに書き写す（今の値が空なら、新しく書く）。`,
      "- どれも1行で書き、途中で改行しない。",
      "- 説明は、上のコードの実際の動きに合わせて、どんなゲームで、何をめざし、何に気をつけるのかが分かる文にする（60文字まで）。操作の方法やキーの名前は書かない。",
      ...(items.length
        ? [
            "- 操作の説明は、上のコードの実際の動きに合わせて、短く書く（10文字くらいまで）。キャラクターになって遊ぶなら名詞（例: 移動、ジャンプ）、物を手で動かすように遊ぶなら動詞（例: カゴを動かす）で書く。キーを押し続ける操作には、前に「長押しで」を付ける。",
          ]
        : []),
      "- 行は足さない・消さない。使うキーを変える・操作を増やすなど、ゲームの動きを変えることは、ここではできない。「直してほしいこと」に入っていたら、その分は変えずに、コードブロックの前に「それは、ゲームを作ったチャットで頼んでください」と1行だけ書く。",
    ].join("\n") + "\n"
  );
}
