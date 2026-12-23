// 右側: 貼り付けて実行するボタンと、ゲーム・コード・メッセージ・サムネイル
import type { ReactNode } from "react";

import { readMeta } from "../../packages/shared/src/index.ts";
import { CodeView } from "./CodeView.tsx";
import type { HistoryItem } from "./db.ts";
import { backToGame, runGame } from "./game.ts";
import { GameView } from "./GameView.tsx";
import { Messages } from "./Messages.tsx";
import { readPasted } from "./paste.ts";
import { pasteAndRun } from "./paste-run.ts";
import { setStudio, useStudio, type ViewName } from "./state.ts";
import { ThumbTab } from "./ThumbTab.tsx";
import { brokenVersion, playingVersion, versionLabel } from "./versions.ts";
import { showView } from "./views.ts";

/** 遊ぶ版を選んで動かす（最新なら null） */
function playVersion(playSeq: number | null) {
  setStudio({ playSeq });
  runGame();
}

export function PlayPane() {
  const old = useStudio(playingVersion);
  return (
    <section className="play">
      <PlayBar />
      {old && <OldVersion version={old} />}
      <Views />
    </section>
  );
}

function PlayBar() {
  const { draft, versions, playSeq, playStatus } = useStudio();
  const { ver } = readMeta(draft.code);
  return (
    <div className="row">
      <button
        type="button"
        className="primary"
        id="paste-run"
        onClick={() => readPasted(pasteAndRun)}
      >
        📋 貼り付けて実行
      </button>
      <button type="button" id="run" disabled={!draft.code.trim()} onClick={runGame}>
        ↻ 最初から
      </button>
      <label className="inline">
        遊ぶ版{" "}
        <select
          id="play-version"
          value={playSeq ?? ""}
          onChange={(e) => playVersion(e.target.value === "" ? null : Number(e.target.value))}
        >
          <option value="">最新{ver !== null && `（ver ${ver}）`}</option>
          {versions
            .filter((h) => h.code !== draft.code) // 最新と同じものは「最新」として出す
            .map((h) => (
              <option
                key={h.seq}
                value={h.seq}
                className={brokenVersion(h, versions) ? "broken" : undefined}
              >
                {versionLabel(h, versions)}
              </option>
            ))}
        </select>
      </label>
      <span className="spacer" />
      <span className="meta" id="play-status">
        {playStatus}
      </span>
    </div>
  );
}

// ---------------- 古い版を試しに遊んでいるとき ----------------

function OldVersion({ version }: { version: HistoryItem }) {
  const latest = useStudio((s) => readMeta(s.draft.code).ver);
  return (
    <div id="play-banner" className="play-banner">
      <p id="play-banner-text">
        {`ver ${version.ver ?? "なし"} を試しに遊んでいます（最新は ver ${latest ?? "なし"}）。作品のコードは最新のままです。`}
      </p>
      <VersionNotes version={version} />
      <div className="row">
        <button type="button" id="play-latest" onClick={() => playVersion(null)}>
          最新の版に戻す
        </button>
      </div>
    </div>
  );
}

/** その版のメモ（変更点・バグ修正） */
function VersionNotes({ version }: { version: HistoryItem }) {
  const broken = useStudio((s) => brokenVersion(version, s.versions));
  const { ver, notes } = version;
  const { changes = [], bugfixes = [], bugfixOf, prev = null } = notes ?? {};
  if (!broken && !changes.length && !bugfixes.length) return null;
  const now = `ver ${ver ?? "なし"}`;
  return (
    <div className="version-notes" id="history-notes">
      {broken && <p className="broken">⚠ この版にはバグがあります（{broken}）</p>}
      {bugfixes.length > 0 && (
        <NoteList title={`🔧 ver ${bugfixOf ?? "?"} のバグ修正:`} items={bugfixes} />
      )}
      {changes.length > 0 && (
        <NoteList
          title={prev !== null ? `ver ${prev} → ${now} の変更点:` : `${now} の変更点:`}
          items={changes}
        />
      )}
    </div>
  );
}

function NoteList({ title, items }: { title: string; items: string[] }) {
  return (
    <>
      <p>{title}</p>
      <ul>
        {items.map((text, i) => (
          <li key={i}>{text}</li>
        ))}
      </ul>
    </>
  );
}

// ---------------- 表示の切り替え ----------------

function Views() {
  const unread = useStudio((s) => s.unread);
  const view = useStudio((s) => s.view);
  const tab = (name: ViewName, label: ReactNode, open = () => showView(name)) => (
    <button type="button" role="tab" data-view={name} aria-selected={view === name} onClick={open}>
      {label}
    </button>
  );
  // 隠れているあいだも作ったままにする（ゲームが止まらないように）
  const panel = (name: ViewName, content: ReactNode) => (
    <div className="view" id={`view-${name}`} hidden={view !== name}>
      {content}
    </div>
  );
  return (
    <>
      <nav className="views" role="tablist">
        {tab("game", "ゲーム", backToGame)}
        {tab("code", "コード")}
        {tab(
          "message",
          <>
            メッセージ
            {unread && <span className="dot" id="message-dot" />}
          </>,
        )}
        {tab("thumb", "サムネイル")}
      </nav>
      {panel("message", <Messages />)}
      {panel("thumb", <ThumbTab />)}
      {panel("game", <GameView />)}
      {panel("code", <CodeView />)}
    </>
  );
}
