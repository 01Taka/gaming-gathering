// 素材を選ぶ画面。ライブラリとオリジナル素材を、3つの使い方（取り込む・入れ替える・代わりを選ぶ）で共通に使う
import { type ReactNode, useEffect, useRef, useState } from "react";

import {
  BUILTIN_SE,
  type Genre,
  GENRES,
  sortLibrary,
  standInKind,
} from "../../packages/shared/src/index.ts";
import { current } from "./asset-state.ts";
import {
  assetName,
  describeAsset,
  groupOf,
  groupsOf,
  lib,
  ownAssets,
  SILENT_ID,
  standInOf,
} from "./asset-store.ts";
import { isImported } from "./asset-work.ts";
import { AssetLine, copyOnClick } from "./AssetLine.tsx";
import { Group } from "./Group.tsx";
import { Modal } from "./Modal.tsx";
import { OwnList } from "./OwnList.tsx";
import {
  closePicker,
  type PickTarget,
  playInOrder,
  RANDOM_COUNT,
  repick,
  setSearch,
  showGenre,
  showSource,
  stopPlaying,
  usePicker,
} from "./picker-state.ts";
import { useStudio } from "./state.ts";
import { toast } from "./ui.js";
import { importAsset, setStandIn, swapAsset } from "./wishes.ts";

export function Picker() {
  const target = usePicker((s) => s.target);
  return (
    <Modal id="picker-dialog" open={Boolean(target)} onClose={closePicker}>
      {target && <PickerBody target={target} />}
    </Modal>
  );
}

const TITLES = {
  import: () => "素材を取り込む",
  swap: (id: string) => `${assetName(id)}を入れ替える`,
  standin: (id: string) => `${assetName(id)}の代わりを選ぶ`,
};

const SOURCES = [
  ["library", "ライブラリ"],
  ["own", "オリジナル素材"],
] as const;

function PickerBody({ target }: { target: PickTarget }) {
  const { mode, id } = target;
  const genre = usePicker((s) => s.genre);
  const source = usePicker((s) => s.source);
  // 「取り込み済み」は開いている作品、並べる素材は読み込んだ素材で決まる
  useStudio((s) => s.draft);
  useStudio((s) => s.assetsRead);
  const all = source === "library" ? lib.assets : ownAssets;
  return (
    <>
      <div className="head">
        <h2 id="picker-title">{TITLES[mode](id)}</h2>
        <span className="spacer" />
        <button type="button" id="picker-close" onClick={closePicker}>
          閉じる
        </button>
      </div>
      <div id="picker-body">
        {mode === "standin" ? (
          GENRES[genre].kind === "image" && <CustomStandIn target={target} genre={genre} />
        ) : (
          <div className="seg" id="lib-mode" role="radiogroup" aria-label="素材の種類">
            {SOURCES.map(([name, label]) => (
              <button
                key={name}
                type="button"
                role="radio"
                data-libmode={name}
                aria-checked={name === source}
                onClick={() => showSource(name)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {mode === "import" && (
          <div className="genre-tabs" id="lib-genre" role="tablist" aria-label="ジャンル">
            {(Object.keys(GENRES) as Genre[]).map((g) => (
              <button
                key={g}
                type="button"
                role="tab"
                data-genre={g}
                aria-selected={g === genre}
                onClick={() => showGenre(g)}
              >
                {`${GENRES[g].label}（${all.filter((a) => a.genre === g).length}）`}
              </button>
            ))}
          </div>
        )}
        {source === "library" ? (
          <LibraryList target={target} genre={genre} />
        ) : (
          <OwnList genre={genre} actionFor={actionFor(target)} />
        )}
      </div>
    </>
  );
}

/** 行の右のボタンを作る関数 */
function actionFor(target: PickTarget): (id: string) => ReactNode {
  const off = (text: string) => (
    <button type="button" disabled>
      {text}
    </button>
  );
  const on = (text: string, onClick: () => void) => (
    <button type="button" className="primary" onClick={onClick}>
      {text}
    </button>
  );
  const { mode } = target;
  if (mode === "import") {
    const { now } = current();
    return (id) =>
      isImported(now, id) ? off("取り込み済み") : on("この作品に取り込む", () => importAsset(id));
  }
  if (mode === "swap")
    return (id) => {
      if (id === target.id) return off("いまの素材");
      if (id === target.value) return off("選んである素材");
      return on("これと入れ替える", () => {
        closePicker();
        swapAsset(target.id, id);
      });
    };
  return (id) => {
    const value = id === SILENT_ID ? null : id;
    if (value === target.value) return off("いまの代わり");
    return on("これにする", () => chooseStandIn(target.id, value));
  };
}

function chooseStandIn(id: string, value: string | null) {
  closePicker();
  setStandIn(id, value);
}

// ---------------- 代わりの色と絵文字 ----------------

const isColor = (text: string) => /^#[0-9a-f]{6}$/i.test(text);

function CustomStandIn({ target, genre }: { target: PickTarget; genre: Genre }) {
  const now = standInOf(target.id, target.value);
  const [code, setCode] = useState(isColor(now.text) ? now.text : "#7b3fe4");
  const [color, setColor] = useState(code); // カラーコードを書いているあいだは、最後の正しい色
  const [emoji, setEmoji] = useState(now.kind === "emoji" ? now.text : "");

  /** 入力した色か絵文字を使う。使えない値なら知らせる */
  function choose(kind: "color" | "emoji", value: string) {
    if (standInKind(genre, value, () => undefined) === kind) chooseStandIn(target.id, value);
    else
      toast(
        kind === "color" ? "色は #7b3fe4 のような形で書いてください" : "絵文字を1つ入れてください",
        4000,
        { warn: true },
      );
  }

  return (
    <div id="stand-in-view">
      <div className="row" id="stand-in-color-row">
        <label htmlFor="stand-in-code">色</label>
        <input
          type="color"
          id="stand-in-color"
          aria-label="色を選ぶ"
          value={color}
          onChange={(e) => {
            setColor(e.target.value);
            setCode(e.target.value);
          }}
        />
        <input
          id="stand-in-code"
          maxLength={7}
          aria-label="カラーコード"
          value={code}
          onChange={(e) => {
            setCode(e.target.value);
            if (isColor(e.target.value)) setColor(e.target.value);
          }}
        />
        <button
          type="button"
          className="primary"
          id="stand-in-color-ok"
          onClick={() => choose("color", code.trim())}
        >
          この色にする
        </button>
      </div>
      {genre === "icon" && (
        <div className="row" id="stand-in-emoji-row">
          <label htmlFor="stand-in-emoji">絵文字</label>
          <input
            id="stand-in-emoji"
            maxLength={16}
            placeholder="例: ⭐"
            value={emoji}
            onChange={(e) => setEmoji(e.target.value)}
          />
          <button
            type="button"
            className="primary"
            id="stand-in-emoji-ok"
            onClick={() => choose("emoji", emoji.trim())}
          >
            この絵文字にする
          </button>
        </div>
      )}
    </div>
  );
}

// ---------------- ライブラリ ----------------

type LibraryRow = { id: string; name: string; group?: string; tags?: string[] };

/** 素材の名前・ID・タグに、さがす言葉が全部入っているか */
function matchesWords(a: LibraryRow, words: string[]): boolean {
  const text = [a.name, a.id, a.group ?? "", ...(a.tags ?? [])].join(" ").toLowerCase();
  return words.every((w) => text.includes(w));
}

/** 内蔵の音はいつでも使えるので、取り込むときには出さない。「無音」は代わりだけに使える */
function builtinRows(mode: PickTarget["mode"], genre: Genre): LibraryRow[] {
  const rows: LibraryRow[] = [];
  if (mode === "standin" && GENRES[genre].kind === "sound")
    rows.push({ id: SILENT_ID, name: "無音" });
  if (mode !== "import" && genre === "se")
    rows.push(...Object.entries(BUILTIN_SE).map(([id, name]) => ({ id, name })));
  return rows;
}

function LibraryList({ target, genre }: { target: PickTarget; genre: Genre }) {
  const search = usePicker((s) => s.search);
  const picks = usePicker((s) => s.picks[genre]);
  const action = actionFor(target);
  const inGenre = sortLibrary(lib.assets.filter((a) => a.genre === genre));
  const builtins = builtinRows(target.mode, genre);
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  // さがしているときは、小ジャンルに分けずに全部から出す
  const hits = words.length
    ? [...builtins, ...inGenre].filter((a) => matchesWords(a, words))
    : null;
  const section = { genre, action };
  const mustPick = !picks && inGenre.length > 0;
  useEffect(() => {
    if (mustPick) repick(genre);
  }, [mustPick, genre]);
  return (
    <div id="lib-view">
      {inGenre.length > 0 && (
        <input
          type="search"
          id="lib-search"
          placeholder="名前やタグでさがす"
          aria-label="素材をさがす"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      )}
      <div className="lib-groups" id="lib-list">
        {hits ? (
          hits.length > 0 && (
            <LibrarySection {...section} group="search" title="さがした結果" rows={hits} atFirst />
          )
        ) : (
          <>
            {builtins.length > 0 && (
              <LibrarySection
                {...section}
                group="builtin"
                title="内蔵の音"
                rows={builtins}
                atFirst
              />
            )}
            {picks && (
              <LibrarySection
                {...section}
                group="random"
                title={`🎲 ランダム${RANDOM_COUNT[genre]}選`}
                rows={picks.flatMap((id) => lib.byId.get(id) ?? [])}
                atFirst
              />
            )}
            {groupsOf(genre, inGenre).map((g) => (
              <LibrarySection
                key={g}
                {...section}
                group={g}
                title={g}
                rows={inGenre.filter((a) => groupOf(a) === g)}
              />
            ))}
          </>
        )}
      </div>
      {(hits ?? inGenre).length === 0 && (
        <p className="note" id="lib-empty">
          {emptyText(genre, inGenre.length > 0)}
        </p>
      )}
    </div>
  );
}

function emptyText(genre: Genre, searched: boolean): string {
  if (lib.failed) return "素材ライブラリを読み込めませんでした。ページを再読み込みしてください。";
  if (!lib.loaded) return "読み込んでいます…";
  if (searched) return "さがしている素材は見つかりませんでした。";
  return `${GENRES[genre].label}の素材は、まだライブラリにありません。`;
}

/** 小ジャンルの欄。効果音なら「▶ 順番に再生」、ランダムの欄なら「ピックしなおす」を一番下に付ける */
function LibrarySection(props: {
  genre: Genre;
  group: string;
  title: string;
  rows: LibraryRow[];
  action: (id: string) => ReactNode;
  /** はじめから開いておく */
  atFirst?: boolean;
}) {
  const { genre, group, title, rows, action, atFirst } = props;
  const playing = usePicker((s) => (s.playing?.group === group ? s.playing.id : null));
  const canPlay = genre === "se" && rows.length > 0 && group !== "builtin";
  return (
    <Group
      openKey={`${genre}:${group}`}
      name={group}
      title={`${title}（${rows.length}）`}
      atFirst={atFirst}
      footer={
        (canPlay || group === "random") && (
          <div className="row">
            {canPlay && (
              <button
                type="button"
                className="autoplay"
                onClick={() =>
                  playing
                    ? stopPlaying()
                    : playInOrder(
                        group,
                        rows.map((a) => a.id),
                      )
                }
              >
                {playing ? "■ 止める" : "▶ 順番に再生"}
              </button>
            )}
            {group === "random" && (
              <button type="button" onClick={() => repick(genre)}>
                🎲 ピックしなおす
              </button>
            )}
          </div>
        )
      }
    >
      {() =>
        rows.map((a) => (
          <LibraryCard key={a.id} row={a} playing={playing === a.id}>
            {action(a.id)}
          </LibraryCard>
        ))
      }
    </Group>
  );
}

function LibraryCard(props: { row: LibraryRow; playing: boolean; children: ReactNode }) {
  const { row, playing, children } = props;
  const li = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (playing) li.current?.scrollIntoView({ block: "nearest" });
  }, [playing]);
  const item = describeAsset(row.id);
  const meta = row.tags?.length ? [row.id, ...row.tags].join("・") : undefined;
  return (
    <li ref={li} {...copyOnClick(item, playing ? "asset playing" : "asset")} data-id={row.id}>
      <AssetLine item={item} meta={meta}>
        {children}
      </AssetLine>
    </li>
  );
}
