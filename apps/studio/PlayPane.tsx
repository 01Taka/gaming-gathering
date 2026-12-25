// 右側: 貼り付けて実行するボタンと、ゲーム・コード・メッセージ・サムネイル
import type { ReactNode } from "react";

import { readMeta } from "../../packages/shared/src/index.ts";
import { CodeView } from "./CodeView.tsx";
import type { HistoryItem } from "./db.ts";
import { backToGame, runGame } from "./game.ts";
import { GameView } from "./GameView.tsx";
import { Box, Button, cx, InlineLabel, Tab, TabPanel, Tabs } from "./kit.tsx";
import { Messages } from "./Messages.tsx";
import { parses } from "./parses.ts";
import { readPasted } from "./paste.ts";
import { pasteAndRun } from "./paste-run.ts";
import { openPlayer } from "./player.ts";
import { setStudio, useStudio, type ViewName } from "./state.ts";
import { ThumbTab } from "./ThumbTab.tsx";
import { useNarrow } from "./ui.ts";
import { brokenVersion, ERROR_MARK, playingVersion, versionLabel } from "./versions.ts";
import { showView } from "./views.ts";

function restart() {
  runGame();
  openPlayer();
}

/** 遊ぶ版を選んで動かす（最新なら null） */
function playVersion(playSeq: number | null) {
  setStudio({ playSeq });
  runGame();
}

export function PlayPane({ className }: { className: string }) {
  const old = useStudio(playingVersion);
  return (
    <section className={cx("flex min-h-0 min-w-0 flex-col gap-2.5", className)}>
      <PlayBar />
      {old && <OldVersion version={old} />}
      <Views />
    </section>
  );
}

function PlayBar() {
  const { draft, versions, playSeq, playStatus, error, view } = useStudio();
  const { ver } = readMeta(draft.code);
  const failing = Boolean(draft.code.trim()) && !parses(draft.code);
  const latest = [ver !== null && `ver ${ver}`, failing && ERROR_MARK].filter(Boolean).join("・");
  // エラーの所にも「貼り付けて実行」が出るので、どちらを押すか迷わないように、こちらは押せなくする
  const narrow = useNarrow();
  const atError = narrow && Boolean(error) && view === "game";
  return (
    <div className="row">
      <Button
        look="primary"
        id="paste-run"
        disabled={atError}
        onClick={() => readPasted(pasteAndRun)}
      >
        📋 貼り付けて実行
      </Button>
      <Button id="run" disabled={!draft.code.trim()} onClick={restart}>
        ↻ 最初から
      </Button>
      <InlineLabel className="min-w-0">
        遊ぶ版{" "}
        <select
          id="play-version"
          className="max-w-48 min-w-0"
          value={playSeq ?? ""}
          onChange={(e) => playVersion(e.target.value === "" ? null : Number(e.target.value))}
        >
          <option value="">最新{latest && `（${latest}）`}</option>
          {versions
            .filter((h) => h.code !== draft.code) // 最新と同じものは「最新」として出す
            .map((h) => (
              <option
                key={h.seq}
                value={h.seq}
                className={
                  !parses(h.code) || brokenVersion(h, versions) ? "text-danger" : undefined
                }
              >
                {versionLabel(h, versions)}
              </option>
            ))}
        </select>
      </InlineLabel>
      <span className="note ml-auto max-lg:hidden" id="play-status">
        {playStatus}
      </span>
    </div>
  );
}

// ---------------- 古い版を試しに遊んでいるとき ----------------

function OldVersion({ version }: { version: HistoryItem }) {
  const latest = useStudio((s) => readMeta(s.draft.code).ver);
  return (
    <Box tone="warn" id="play-banner" className="flex flex-col gap-2 text-sm">
      <p className="font-bold" id="play-banner-text">
        {`ver ${version.ver ?? "なし"} を試しに遊んでいます（最新は ver ${latest ?? "なし"}）。作品のコードは最新のままです。`}
      </p>
      <VersionNotes version={version} />
      <div className="row">
        <Button id="play-latest" onClick={() => playVersion(null)}>
          最新の版に戻す
        </Button>
      </div>
    </Box>
  );
}

/** その版のメモ（変更点・バグ修正） */
function VersionNotes({ version }: { version: HistoryItem }) {
  const broken = useStudio((s) => brokenVersion(version, s.versions));
  const { ver, notes } = version;
  const { changes = [], bugfixes = [], bugfixOf, prev = null } = notes ?? {};
  const failing = !parses(version.code);
  if (!failing && !broken && !changes.length && !bugfixes.length) return null;
  const now = `ver ${ver ?? "なし"}`;
  return (
    <div className="border-l-3 border-accent pl-3" id="history-notes">
      {failing && (
        <p className="font-bold text-danger">❌ この版はコードにエラーがあり、動きません</p>
      )}
      {broken && <p className="font-bold text-danger">⚠ この版にはバグがあります（{broken}）</p>}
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
      <ul className="list-disc pl-5">
        {items.map((text, i) => (
          <li key={i}>{text}</li>
        ))}
      </ul>
    </>
  );
}

// ---------------- 表示の切り替え ----------------

/** まだ見ていないものがある印 */
const Dot = ({ id }: { id: string }) => (
  <span
    className="ml-1.5 inline-block size-2 rounded-full bg-danger max-lg:absolute max-lg:top-1 max-lg:right-1"
    id={id}
  />
);

function Views() {
  const unread = useStudio((s) => s.unread);
  const coverNew = useStudio((s) => s.draft.coverNew);
  const view = useStudio((s) => s.view);
  const tab = (name: ViewName, label: ReactNode, open = () => showView(name)) => (
    <Tab data-view={name} selected={view === name} onClick={open}>
      {label}
    </Tab>
  );
  // 隠れているあいだも作ったままにする（ゲームが止まらないように）
  const panel = (name: ViewName, content: ReactNode) => (
    <TabPanel className="gap-2.5" id={`view-${name}`} hidden={view !== name}>
      {content}
    </TabPanel>
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Tabs>
        {tab("game", "ゲーム", backToGame)}
        {tab("code", "コード")}
        {tab(
          "message",
          <>
            メッセージ
            {unread && <Dot id="message-dot" />}
          </>,
        )}
        {tab(
          "thumb",
          <>
            サムネイル
            {coverNew && <Dot id="thumb-dot" />}
          </>,
        )}
      </Tabs>
      {panel("message", <Messages />)}
      {panel("thumb", <ThumbTab />)}
      {panel("game", <GameView />)}
      {panel("code", <CodeView />)}
    </div>
  );
}
