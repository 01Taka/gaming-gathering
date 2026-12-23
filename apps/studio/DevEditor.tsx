// 開発エディタ: 今の状況を選び、書くところだけを書いて、AI に送る文章をコピーする画面
import { useRef } from "react";
import { createRoot } from "react-dom/client";

import type { HistoryItem } from "./db.ts";
import { ErrorBox } from "./ErrorBox.tsx";
import { ImportedAssets } from "./ImportedAssets.tsx";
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
import { copyText, toast } from "./ui.js";
import { brokenVersion, playingVersion, versionLabel } from "./versions.ts";

/** まだ React に移していないところ（studio.js）に頼むこと */
type Actions = {
  /** 動いているゲームに、画面の状態を聞く。答えは「ゲームがバグった」の欄に入る */
  takeSnapshot: () => void;
  openAssetEditor: () => void;
  gotoLine: (line: number) => void;
  /** 止まったゲームの修正依頼 */
  errorText: () => string;
};

/** 長すぎると無料の ChatGPT で貼れないことがある（目安。実際の上限は分からない） */
const PROMPT_WARN_CHARS = 30000;

export function mountDevEditor(box: HTMLElement, actions: Actions) {
  createRoot(box).render(<DevEditor {...actions} />);
}

function DevEditor({ takeSnapshot, openAssetEditor, gotoLine, errorText }: Actions) {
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
      {state.error && <ErrorBox error={state.error} errorText={errorText} gotoLine={gotoLine} />}

      <div className="head">
        <h2>今どうしたい？</h2>
        <Tip>
          いまの状況を選ぶと、書くところだけが出ます。説明書・コード・素材の一覧・これまでの流れは、AIに送る文章へ自動で入ります。
          <br />
          コードがまだないときは「新しく作る」だけ選べます。
        </Tip>
      </div>
      <div className="purposes" id="purpose-list" role="radiogroup">
        {PURPOSES.map((p) => (
          <button
            key={p.id}
            type="button"
            role="radio"
            className="purpose"
            data-purpose={p.id}
            aria-checked={p.id === purpose.id}
            disabled={!hasCode && p.id !== "new"}
            title={p.detail}
            onClick={() => selectPurpose(p.id)}
          >
            <strong>{p.label}</strong>
            <small>{p.hint}</small>
          </button>
        ))}
      </div>

      {purpose.id === "assets" && <AssetsArea openAssetEditor={openAssetEditor} />}

      <div className="purpose-form" id="purpose-form" ref={form}>
        {purpose.fields.map((field) => (
          <FieldRow
            key={`${purpose.id}-${field.key}`}
            id={`pf-${purpose.id}-${field.key}`}
            field={field}
            value={values[field.key] ?? ""}
            onChange={(value) => setFormValues(purpose.id, { [field.key]: value })}
            takeSnapshot={takeSnapshot}
          />
        ))}
      </div>
      <div className="row form-tools">
        {/* 作品ができる前の「新しく作る」は、設定に関係なく消す */}
        {hasCode && (
          <label className="inline" id="auto-clear-row">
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
          </label>
        )}
        <span className="spacer" />
        <button
          type="button"
          id="clear-form"
          disabled={!clearableKeys(purpose.id).some((key) => values[key])}
          onClick={() => {
            if (confirm("このフォームに書いた文章をすべて消しますか？元に戻せません。"))
              clearForm(purpose.id);
          }}
        >
          フォームをすべてクリア
        </button>
      </div>

      {/* 素材がない・コードがないなど、送っても意味がないときはコピーできなくする */}
      {problems.length > 0 && (
        <p className="prompt-problem" id="prompt-problem">
          {problems.join("\n")}
        </p>
      )}
      <div className="row">
        <button
          type="button"
          className="primary"
          id="copy-prompt"
          disabled={problems.length > 0}
          onClick={copy}
        >
          📋 AIに送る文章をコピー
        </button>
        {/* 新しいチャットになるので、新しく始めるときだけ出す */}
        {(purpose.id === "new" || purpose.id === "newai") && <OpenAi />}
        <span className="spacer" />
        <PromptLength length={text.length} />
      </div>
      <details>
        <summary>送る文章を見る</summary>
        <pre id="prompt-preview" className="guide-text">
          {text}
        </pre>
      </details>
    </>
  );
}

function PromptLength({ length }: { length: number }) {
  const long = length > PROMPT_WARN_CHARS;
  return (
    <span className={long ? "meta warn" : "meta"} id="prompt-length">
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

/** 選んだら閉じる（外を押したときは studio.js が閉じる） */
function OpenAi() {
  const menu = useRef<HTMLDetailsElement>(null);
  return (
    <details className="ai-menu" id="open-ai" ref={menu}>
      <summary className="button">AIを開く ▾</summary>
      <div className="ai-menu-list">
        {AI_SITES.map(([name, url]) => (
          <a
            key={name}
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
function AssetsArea({ openAssetEditor }: { openAssetEditor: () => void }) {
  return (
    <div className="assets-area" id="assets-area">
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
        <span className="spacer" />
        <button type="button" id="goto-library" onClick={openAssetEditor}>
          🎨 素材エディタを開く
        </button>
      </div>
      <ImportedAssets />
    </div>
  );
}

// ---------------- 入力欄 ----------------

type InputProps = { id: string; value: string; onChange: (value: string) => void };

function FieldRow(props: InputProps & { field: Field; takeSnapshot: () => void }) {
  const { id, field, value, onChange, takeSnapshot } = props;
  const check = field.type === "check";
  const label = (
    <label htmlFor={id} className={check ? "inline" : undefined}>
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
    <div className="field">
      {field.tip ? (
        <div className="head">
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
      {warning && <p className="field-warn">{warning}</p>}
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
        <button type="button" onClick={take}>
          今の画面の状態を取り込む
        </button>
        {taken && (
          <button type="button" onClick={clear}>
            消す
          </button>
        )}
      </div>
      {taken && <small>取り込み済み（もう一度押すと取り込み直します）</small>}
    </>
  );
}
