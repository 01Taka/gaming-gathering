// 開発エディタ: 今の状況を選び、書くところだけを書いて、AI に送る文章をコピーする画面
import { useRef } from "react";

import { askOk } from "./ask.ts";
import { AssetWarning } from "./AssetWarning.tsx";
import type { HistoryItem } from "./db.ts";
import { ErrorBox } from "./ErrorBox.tsx";
import { takeSnapshot } from "./game.ts";
import { ImportedAssets } from "./ImportedAssets.tsx";
import { Button, buttonClass, cx, InlineLabel } from "./kit.tsx";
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
import { type Field, PURPOSES } from "./prompts.ts";
import { remember, setStudio, useStudio } from "./state.ts";
import { Tip } from "./Tip.tsx";
import { copyText, toast } from "./ui.ts";
import { useCloseOutside } from "./use-close-outside.ts";
import { brokenVersion, playingVersion, versionLabel } from "./versions.ts";
import { showTab } from "./views.ts";

/** 長すぎると無料の ChatGPT で貼れないことがある（目安。実際の上限は分からない） */
const PROMPT_WARN_CHARS = 30000;

export function DevEditor() {
  const state = useStudio();
  const form = useRef<HTMLDivElement>(null);
  const hasCode = Boolean(state.draft.code.trim());
  const purpose = currentPurpose(state);
  const values = formValues(purpose.id, state);
  const { text, missing, problems } = currentPrompt(state);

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
      {state.error && <ErrorBox error={state.error} />}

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
          {PURPOSES.map((p) => (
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
          {PURPOSES.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      )}

      {purpose.id === "assets" && <AssetsArea />}

      <div className="flex flex-col gap-3" id="purpose-form" ref={form}>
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
      <div className="row">
        {/* 作品ができる前の「新しく作る」は、設定に関係なく消す */}
        {hasCode && (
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
      <div className="row">
        <Button
          look="primary"
          size={hasCode ? "normal" : "big"}
          id="copy-prompt"
          className="max-lg:hidden"
          disabled={problems.length > 0}
          onClick={copy}
        >
          📋 AIに送る文章をコピー
        </Button>
        {/* 新しいチャットになるので、新しく始めるときだけ出す */}
        {(purpose.id === "new" || purpose.id === "newai") && (
          <OpenAi id="open-ai" className="max-lg:hidden" />
        )}
        <span className="flex-1" />
        <PromptLength length={text.length} />
      </div>
      <details>
        <summary>送る文章を見る</summary>
        <pre
          id="prompt-preview"
          className="mt-2 max-h-90 overflow-auto rounded-lg bg-bg p-3 font-mono text-xs whitespace-pre-wrap"
        >
          {text}
        </pre>
      </details>
      {state.tab === "prompt" && <AssetWarning canOpen />}
      <PhoneActions copy={copy} canCopy={!problems.length} />
    </>
  );
}

/** スマホの幅で、いつも画面の下に出しておくボタン。使う順に左から並べる */
function PhoneActions({ copy, canCopy }: { copy: () => void; canCopy: boolean }) {
  const shape = "min-h-12 px-1.5! text-sm short:min-h-10";
  return (
    <>
      <div className="h-(--actions) lg:hidden" />
      <div
        className="fixed inset-x-0 bottom-[calc(var(--nav)+env(safe-area-inset-bottom))] z-10 border-t border-line bg-panel px-safe-4 lg:hidden"
        id="phone-actions"
      >
        <div className="flex h-(--actions) items-center gap-2 *:flex-1">
          <Button
            look="primary"
            className={shape}
            id="phone-copy"
            disabled={!canCopy}
            onClick={copy}
          >
            文章をコピー
          </Button>
          <OpenAi id="phone-ai" up buttonClassName={shape} />
          <Button
            look="primary"
            className={shape}
            id="phone-paste"
            onClick={() => readPasted(pasteAndRun)}
          >
            貼り付けて実行
          </Button>
        </div>
      </div>
    </>
  );
}

function PromptLength({ length }: { length: number }) {
  const long = length > PROMPT_WARN_CHARS;
  return (
    <span
      className={cx("text-[13px]", long ? "font-bold text-warn" : "text-quiet")}
      id="prompt-length"
    >
      約 {length.toLocaleString()} 文字
      {long && "（長いので、貼れないときは部員に相談してください）"}
    </span>
  );
}

const AI_SITES = [
  ["ChatGPT", "https://chatgpt.com/"],
  ["Gemini", "https://gemini.google.com/app"],
  ["Claude", "https://claude.ai/new"],
];

/** 選んだら閉じる（外を押したときも閉じる） */
function OpenAi(props: {
  id: string;
  /** 上に開く */
  up?: boolean;
  className?: string;
  buttonClassName?: string;
}) {
  const { id, up, className, buttonClassName } = props;
  const menu = useCloseOutside();
  return (
    <details className={cx("relative", className)} id={id} ref={menu}>
      <summary
        className={cx(
          buttonClass(),
          "list-none",
          up && "flex! items-center justify-center",
          buttonClassName,
        )}
      >
        AIを開く {up ? "▴" : "▾"}
      </summary>
      <div
        className={cx(
          "absolute left-0 z-5 flex min-w-36 flex-col rounded-lg border border-line bg-panel p-1 shadow-lg",
          up ? "bottom-full mb-1" : "top-full mt-1",
        )}
      >
        {AI_SITES.map(([name, url]) => (
          <a
            key={name}
            className="rounded-md px-2.5 py-2 text-ink no-underline hover:bg-accent-soft"
            href={url}
            target="_blank"
            rel="noopener"
            onClick={() => {
              if (menu.current) menu.current.open = false;
            }}
          >
            {name}
          </a>
        ))}
      </div>
    </details>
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
    <label htmlFor={id} className={cx("font-bold", check && "inline-flex items-center gap-1.5")}>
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
      {field.type === "snapshot" && (
        <Snapshot taken={Boolean(value.trim())} take={takeSnapshot} clear={() => onChange("")} />
      )}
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
  const broken = brokenVersion(chosen, versions);
  if (broken) lines.push(`⚠ この版にはバグがあります（${broken}）。`);
  if (playing && playing.seq !== chosen.seq)
    lines.push(
      `⚠ 今プレイ画面で遊んでいるのは ver ${playing.ver ?? "なし"} ですが、選択しているバージョンは ver ${chosen.ver ?? "なし"} です。`,
    );
  return lines.join(" ");
}

/** おかしな場面の画面の状態を取り込む */
function Snapshot({ taken, take, clear }: { taken: boolean; take: () => void; clear: () => void }) {
  return (
    <>
      <div className="row">
        <Button onClick={take}>今の画面の状態を取り込む</Button>
        {taken && <Button onClick={clear}>消す</Button>}
      </div>
      {taken && <small className="note">取り込み済み（もう一度押すと取り込み直します）</small>}
    </>
  );
}
