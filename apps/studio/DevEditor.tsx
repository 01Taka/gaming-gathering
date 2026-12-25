// 開発エディタ: 今の状況を選び、書くところだけを書いて、AI に送る文章をコピーする画面
import { useEffect, useRef, useState } from "react";

import { askOk } from "./ask.ts";
import { AssetWarning } from "./AssetWarning.tsx";
import type { HistoryItem } from "./db.ts";
import { ErrorBox } from "./ErrorBox.tsx";
import { playAgain } from "./game.ts";
import { ImportedAssets } from "./ImportedAssets.tsx";
import { Button, cx, InlineLabel } from "./kit.tsx";
import { OpenAi } from "./OpenAi.tsx";
import { parses } from "./parses.ts";
import { readPasted } from "./paste.ts";
import { pasteAndRun } from "./paste-run.ts";
import {
  clearableKeys,
  clearForm,
  currentPrompt,
  currentPurpose,
  formValues,
  selectPurpose,
  setCopiedForm,
  setFormValues,
} from "./prompt-form.ts";
import { type Field, type Purpose, PURPOSES } from "./prompts.ts";
import { remember, setStudio, useStudio } from "./state.ts";
import { Tip } from "./Tip.tsx";
import { copyText, toast, useNarrow } from "./ui.ts";
import { brokenVersion, playingVersion, versionLabel } from "./versions.ts";
import { showTab } from "./views.ts";

/** 作品ができたあとに選べる状況。新しい作品は「作品一覧」から始める */
const CHOICES = PURPOSES.filter((p) => p.id !== "new");

/** 長すぎると無料の ChatGPT で貼れないことがある（目安。実際の上限は分からない） */
const PROMPT_WARN_CHARS = 30000;

export function DevEditor() {
  const state = useStudio();
  const narrow = useNarrow();
  const form = useRef<HTMLDivElement>(null);
  const hasCode = Boolean(state.draft.code.trim());
  const purpose = currentPurpose(state);
  const chat = purpose.id === "chat";
  const values = formValues(purpose.id, state);
  const { text, missing, problems } = currentPrompt(state);

  // 「AIを開く」は新しいチャットになる。説明書を送らない依頼をそこに送ると話が通じないので、新しく始めるときだけ出す
  const newChat = purpose.id === "new" || purpose.id === "newai";

  // コピーしてから、答えを貼り付けるまで
  const copied = state.copiedForm?.key === state.draft.key && state.copiedForm.id === purpose.id;

  function copy() {
    if (!state.guide) {
      toast("説明書を読み込み中です。少し待ってからもう一度押してください");
      return;
    }
    if (missing.length) {
      toast(`「${missing[0]}」を書いてください`);
      form.current?.querySelector<HTMLElement>("textarea, select")?.focus();
      return;
    }
    copyText(text, "prompt");
    setCopiedForm({ id: purpose.id, key: state.draft.key, values });
  }

  return (
    <>
      {state.error && !narrow && !state.full && <ErrorBox error={state.error} />}

      <div className="row">
        <h2>{hasCode ? "今どうしたい？" : "どんなゲームを作りたい？"}</h2>
        <Tip>
          {hasCode
            ? "いまの状況を選ぶと、書くところだけが出ます。説明書・コード・素材の一覧・これまでの流れは、AIに送る文章へ自動で入ります。"
            : "書いたら文章をコピーして、AIに送ります。ゲームの作り方の説明書は、文章に自動で入ります。"}
        </Tip>
      </div>
      {/* コードがまだないときは「新しく作る」しか選べないので、出さない */}
      {hasCode && (
        <div
          className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-2 max-lg:hidden"
          id="purpose-list"
          role="radiogroup"
        >
          {CHOICES.map((p) => (
            <button
              key={p.id}
              type="button"
              role="radio"
              className={cx(
                "cursor-pointer rounded-lg border px-3 py-2 text-left",
                p.id === purpose.id
                  ? "border-accent bg-accent-soft ring-1 ring-accent"
                  : "border-line hover:border-accent",
              )}
              data-purpose={p.id}
              aria-checked={p.id === purpose.id}
              title={p.detail}
              onClick={() => selectPurpose(p.id)}
            >
              <strong className="block">{p.label}</strong>
              <span className="text-xs text-quiet">{p.hint}</span>
            </button>
          ))}
        </div>
      )}

      {hasCode && (
        <select
          className="min-h-12 border-accent! bg-accent-soft! text-base font-bold lg:hidden"
          id="phone-purpose"
          aria-label="今どうしたい？"
          value={purpose.id}
          onChange={(e) => selectPurpose(e.target.value)}
        >
          {CHOICES.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      )}

      {purpose.id === "assets" && <AssetsArea />}

      {chat && <ChatGuide />}
      <div className={cx("flex flex-col gap-3", chat && "hidden")} id="purpose-form" ref={form}>
        {purpose.fields.map((field) => (
          <FieldRow
            key={`${purpose.id}-${field.key}`}
            id={`pf-${purpose.id}-${field.key}`}
            field={field}
            value={values[field.key] ?? ""}
            onChange={(value) => setFormValues(purpose.id, { [field.key]: value })}
          />
        ))}
      </div>
      <div className={cx("row", chat && "hidden")}>
        <span className="flex-1" />
        <Button
          look="link"
          size="small"
          id="clear-form"
          disabled={!clearableKeys(purpose.id).some((key) => values[key])}
          onClick={async () => {
            const message = "このフォームに書いた文章をすべて消しますか？元に戻せません。";
            if (await askOk(message, "すべて消す", { danger: true })) clearForm(purpose.id);
          }}
        >
          フォームをすべてクリア
        </Button>
      </div>

      {/* 素材がない・コードがないなど、送っても意味がないときはコピーできなくする */}
      {problems.length > 0 && (
        <p className="text-sm whitespace-pre-wrap text-danger" id="prompt-problem">
          {problems.join("\n")}
        </p>
      )}
      <div className={cx("row max-lg:hidden", chat && "hidden")}>
        <Button
          look="primary"
          size={hasCode ? "normal" : "big"}
          id="copy-prompt"
          disabled={problems.length > 0}
          onClick={copy}
        >
          📋 AIに送る文章をコピー
        </Button>
        {newChat && <OpenAi id="open-ai" />}
      </div>
      <details className={cx(chat && "hidden")}>
        <summary>
          送る文章を見る
          <PromptLength length={text.length} />
        </summary>
        <pre
          id="prompt-preview"
          className="mt-2 max-h-90 overflow-auto rounded-lg bg-bg p-3 font-mono text-xs whitespace-pre-wrap"
        >
          {text}
        </pre>
      </details>
      {state.tab === "prompt" && <AssetWarning canOpen />}
      {newChat && <OpenAi id="phone-ai" className="lg:hidden" buttonClassName="min-h-12" up />}
      {/* 作品ができる前の「新しく作る」は、設定に関係なく消す */}
      {hasCode && !chat && (
        <InlineLabel className="text-[13px]" id="auto-clear-row">
          <input
            type="checkbox"
            id="auto-clear"
            checked={state.autoClear}
            onChange={(e) => {
              setStudio({ autoClear: e.target.checked });
              remember("autoClearForm", e.target.checked);
            }}
          />{" "}
          貼り付けて実行したら、送った文章を自動で消す
        </InlineLabel>
      )}
      <PhoneActions chat={chat} copy={copy} canCopy={!problems.length} copied={copied} />
    </>
  );
}

/** 「変えたい・足したい」の案内に書く、ほかの項目を選ぶとき */
const WHEN: Partial<Record<Purpose["id"], string>> = {
  assets: "効果音・BGM・画像を入れたい",
  bug: "敵が見えない、音がズレるなど、思ったとおりに動かない",
  unstable: "言うことを聞かない、直したバグがまた出る",
  revert: "前の版のほうがよかった",
  newai: "前のチャットがない、別のAIを使いたい",
};

/** 「変えたい・足したい」: ここで文章を作らず、作ったときのチャットに続けて頼めばよいことを伝える */
function ChatGuide() {
  return (
    <div
      className="flex flex-col gap-3 rounded-lg border border-accent bg-accent-soft p-4 text-sm"
      id="chat-guide"
    >
      <p className="text-base font-bold">
        このゲームを作ったAIのチャットに、変えたいところを続けて書いて送ってください。
      </p>
      <ChatExample />
      <p>返ってきたコードをコピーして「📋 貼り付けて実行」を押すと、新しい版になります。</p>
      <div className="border-t border-line pt-3">
        <p className="mb-1.5 font-bold">ほかの項目を選ぶとき</p>
        <ul className="flex list-disc flex-col gap-1.5 pl-5">
          {CHOICES.filter((p) => p.id in WHEN).map((p) => (
            <li key={p.id}>
              <strong className="block">{p.label}</strong>
              <span className="text-quiet">{WHEN[p.id]}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** アクション・パズル・レースの例。スマホで1行に入る長さにする */
const CHAT_EXAMPLES = [
  "敵を遅くして、ボスも出して",
  "消えるブロックを、光らせて",
  "車を速くして、坂道も足して",
];

/** 1文字打ち込む・打ち終わって止めておく・1文字消す時間（ミリ秒） */
const TYPE_MS = 100;
const HOLD_MS = 2200;
const ERASE_MS = 40;

/**
 * 例を順番に、1文字ずつ打ち込んで消す。今見せる文字を返す。
 * 文字を幅で隠すと、書体によって次の文字がはみ出すので、文字そのものを足し引きする
 */
function useTyping(texts: string[]): string {
  const [{ index, length, erasing }, setNow] = useState({ index: 0, length: 0, erasing: false });
  // 動きを減らす設定の人には、最初の例だけを出す
  const [still] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  const text = texts[index];
  useEffect(() => {
    if (still) return;
    const full = length === text.length;
    const step = () => {
      if (!erasing) setNow({ index, length: full ? length - 1 : length + 1, erasing: full });
      else if (length > 0) setNow({ index, length: length - 1, erasing });
      else setNow({ index: (index + 1) % texts.length, length: 1, erasing: false });
    };
    const timer = setTimeout(step, erasing ? ERASE_MS : full ? HOLD_MS : TYPE_MS);
    return () => clearTimeout(timer);
  }, [texts, text, index, length, erasing, still]);
  return still ? texts[0] : text.slice(0, length);
}

/** AI のチャットの入力欄に似せた、書き方の例。順番に打ち込まれる。ここには入力できないので、読み上げでは文章だけを伝える */
function ChatExample() {
  const typed = useTyping(CHAT_EXAMPLES);
  const icon = {
    className: "size-5 flex-none text-quiet",
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round",
  } as const;
  return (
    <div
      className="flex cursor-default items-center gap-3 rounded-full border border-line bg-panel px-4 py-3 shadow-sm select-none"
      id="chat-example"
      role="img"
      aria-label={`例: ${CHAT_EXAMPLES.join(" / ")}`}
    >
      <svg {...icon}>
        <path d="M12 5v14M5 12h14" />
      </svg>
      <span className="min-w-0 flex-1 whitespace-nowrap max-[359px]:text-xs">
        {typed}
        <span className="ml-px border-r-2 border-accent motion-reduce:hidden" />
      </span>
      <svg {...icon}>
        <rect x="9" y="3" width="6" height="11" rx="3" />
        <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
      </svg>
    </div>
  );
}

type PhoneActionsProps = { chat: boolean; copy: () => void; canCopy: boolean; copied: boolean };

/** スマホの幅で、いつも画面の下に出しておく、次に押すボタン。コピーする前はコピー、したあとは貼り付け。チャットで頼むときは貼り付けだけ */
function PhoneActions({ chat, copy, canCopy, copied }: PhoneActionsProps) {
  const shape = "min-h-12 short:min-h-10";
  return (
    <>
      <div className="h-(--actions) lg:hidden" />
      <div
        className="fixed inset-x-0 bottom-[calc(var(--nav)+env(safe-area-inset-bottom))] z-10 border-t border-line bg-panel px-safe-4 lg:hidden"
        id="phone-actions"
      >
        <div className="flex h-(--actions) items-center gap-2">
          {!chat && (
            <Button
              look={copied ? "plain" : "primary"}
              className={cx(shape, !copied && "flex-1")}
              id="phone-copy"
              disabled={!canCopy}
              onClick={copy}
            >
              {copied ? "もう一度コピー" : "📋 AIに送る文章をコピー"}
            </Button>
          )}
          {(copied || chat) && (
            <Button
              look="primary"
              className={cx(shape, "flex-1")}
              id="phone-paste"
              onClick={() => readPasted(pasteAndRun)}
            >
              📋 貼り付けて実行
            </Button>
          )}
        </div>
      </div>
    </>
  );
}

/** 送る文章の長さ。長すぎるときは、貼れないかもしれないことも書く */
function PromptLength({ length }: { length: number }) {
  const long = length > PROMPT_WARN_CHARS;
  return (
    <span className={cx(long ? "font-bold text-warn" : "text-quiet")} id="prompt-length">
      （約 {length.toLocaleString()} 文字
      {long && "。長いので、貼れないときは部員に相談してください"}）
    </span>
  );
}

/** 「素材に関する依頼」を選んだときだけ出す */
function AssetsArea() {
  return (
    <div id="assets-area">
      <div className="row">
        <strong>素材</strong>
        <Tip>
          「足りない素材は、AIがライブラリから選ぶ」にチェックがあると、AIは「取り込んだ素材」を優先して使い、足りない分をライブラリの一覧から選びます。外すと「取り込んだ素材」だけを使います。
          <br />
          コードで使われた素材は「📋 貼り付けて実行」のときに自動で「取り込んだ素材」に入ります。
          <br />
          使ってほしい素材があるときは、素材エディタの「素材を取り込む」で選び、下に出る文章を AI
          に送ってください。
        </Tip>
        <span className="flex-1" />
        <Button id="goto-library" onClick={() => showTab("library")}>
          🎨 素材エディタを開く
        </Button>
      </div>
      <ImportedAssets />
    </div>
  );
}

// ---------------- 入力欄 ----------------

type InputProps = { id: string; value: string; onChange: (value: string) => void };

function FieldRow(props: InputProps & { field: Field }) {
  const { id, field, value, onChange } = props;
  const check = field.type === "check";
  const label = (
    <label
      htmlFor={id}
      className={cx("font-bold", check && "inline-flex items-center gap-1.5 max-lg:min-h-10")}
    >
      {check && (
        <input
          type="checkbox"
          id={id}
          checked={value !== "off"}
          onChange={(e) => onChange(e.target.checked ? "" : "off")}
        />
      )}
      {field.label}
    </label>
  );
  return (
    <div className="flex flex-col gap-1">
      {field.tip ? (
        <div className="row">
          {label}
          <Tip>{field.tip}</Tip>
        </div>
      ) : (
        label
      )}
      {field.type === "version" && <VersionSelect id={id} value={value} onChange={onChange} />}
      {field.type === "record" && <PlayRecord />}
      {!field.type && (
        <textarea
          id={id}
          rows={4}
          placeholder={field.placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </div>
  );
}

/** 戻る版を選ぶ */
function VersionSelect({ id, value, onChange }: InputProps) {
  const versions = useStudio((s) => s.versions);
  const playing = useStudio(playingVersion);
  const chosen = versions.find((h) => String(h.seq) === value);
  const warning = chosen && versionWarning(chosen, playing, versions);
  return (
    <>
      <select
        id={id}
        value={chosen ? String(chosen.seq) : ""}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">
          {versions.length ? "選んでください" : "（まだバージョンがありません）"}
        </option>
        {versions.map((h) => (
          <option key={h.seq} value={h.seq}>
            {versionLabel(h, versions)}
          </option>
        ))}
      </select>
      {warning && (
        <p className="text-sm font-bold text-warn" data-ui="field-warn">
          {warning}
        </p>
      )}
    </>
  );
}

function versionWarning(
  chosen: HistoryItem,
  playing: HistoryItem | undefined,
  versions: HistoryItem[],
): string {
  const lines = [];
  if (!parses(chosen.code)) lines.push("❌ この版はコードにエラーがあり、動きません。");
  const broken = brokenVersion(chosen, versions);
  if (broken) lines.push(`⚠ この版にはバグがあります（${broken}）。`);
  if (playing && playing.seq !== chosen.seq)
    lines.push(
      `⚠ 今プレイ画面で遊んでいるのは ver ${playing.ver ?? "なし"} ですが、選択しているバージョンは ver ${chosen.ver ?? "なし"} です。`,
    );
  return lines.join(" ");
}

/** 遊んだときの、直前10秒の記録。ゲームから離れると、自動で付く */
function PlayRecord() {
  const taken = useStudio((s) => Boolean(s.playRecord));
  return (
    <div
      className="flex items-center gap-3 rounded-lg border border-line bg-bg px-3 py-2 text-sm"
      id="play-record"
    >
      <p className="flex-1">
        {taken ? "✅ 自動で付けました" : "まだありません"}
        <span className="block text-quiet">
          {taken
            ? "物の位置と重なり・当たった瞬間・鳴らした音"
            : "おかしな場面まで遊ぶと、自動で付きます"}
        </span>
      </p>
      <Button onClick={playAgain}>{taken ? "取り直す" : "遊ぶ"}</Button>
    </div>
  );
}
