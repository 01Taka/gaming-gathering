// 素材エディタのトップ画面: この作品の素材と、まだコードに入っていない変更
import { Fragment } from "react";

import { defaultStandIn, OWN_ID_RE } from "../../packages/shared/src/index.ts";
import { assetsByGenre, type AssetsNow, current, hasCode } from "./asset-state.ts";
import { type AssetItem, describeAsset, standInOf } from "./asset-store.ts";
import { importsOf } from "./asset-work.ts";
import { AssetLine, copyOnClick, IconButton, type Pick, StandInLine } from "./AssetLine.tsx";
import { AssetWarning } from "./AssetWarning.tsx";
import { Button, cx } from "./kit.tsx";
import { openPicker } from "./picker-state.ts";
import { useStudio } from "./state.ts";
import { Tip } from "./Tip.tsx";
import { stopImport, undoWish } from "./wishes.ts";

export function AssetEditor() {
  // 開発エディタにも同じ警告を出すので、開いているほうにだけ作る
  const open = useStudio((s) => s.tab === "library");
  // 中身は、開いている作品と読み込んだ素材で決まる
  useStudio((s) => s.draft);
  useStudio((s) => s.assetsRead);
  if (!open) return null;
  const state = current();
  const { base, wishes, now } = state;
  const ids = new Set([...importsOf(base), ...importsOf(now), ...base.used]);
  // 入れ替えで使う素材は、入れ替える素材のカードの中に出す
  for (const to of Object.values(wishes.swaps)) if (!base.used.has(to)) ids.delete(to);
  for (const from of Object.keys(wishes.swaps)) ids.add(from);
  const genres = assetsByGenre(ids, base.used);
  const count = genres.reduce((n, { items }) => n + items.length, 0);
  return (
    <>
      <div className="row">
        <h2>
          この作品の素材
          <span id="work-assets-total">{count > 0 && `（${count} 個）`}</span>
        </h2>
        <Tip>
          この作品で使っている素材と、取り込んだ素材です。カードを押すと、素材の名前をコピーします。
          <br />
          <b>取り込む</b>:
          AIに「使ってよい素材」として伝わります。どの場面で使うかは、「ついでに頼みたいこと」や、開発エディタの「素材に関する依頼」で、素材の名前を書いて頼みます。
          <br />
          <b>入れ替え</b>:
          ゲームで使っている素材の絵（音は🔊）を押すと、別の素材に替えられます。一部の場面だけ替えたいときは、新しい素材を取り込んで、「ついでに頼みたいこと」に書きます。
          <br />
          <b>代わり</b>:
          提出した作品に、オリジナル素材のファイルは入りません。提出した作品で代わりに使う素材・色・絵文字です。「代わり」の絵を押すと選べます。はじめは、音は無音、背景は白、アイコンは黒です。
          <br />
          <b>✕</b>: 取り込みをやめます。ゲームで使っている素材では押せません。
          <br />
          <b>青い枠と ↩</b>: 変えたところは、AI のコードに入るまで青くなります。↩
          を押すと、やめて今のコードに合わせます。変更をまとめてからコピーすると、AI
          とのやり取りが1回で済みます。
        </Tip>
        <span className="flex-1" />
        <Button look="primary" id="open-picker" onClick={() => openPicker("import")}>
          ＋ 素材を取り込む
        </Button>
      </div>
      {count === 0 && (
        <p className="note" id="work-assets-empty">
          {hasCode()
            ? "この作品の素材は、まだありません。"
            : "作品ができると、使っている素材がここに並びます。"}
        </p>
      )}
      <div id="work-assets">
        {genres.map(({ genre, label, items }) => (
          <Fragment key={genre}>
            <h3 className="mt-3 mb-1.5">
              {label}（{items.length}）
            </h3>
            <ul className="flex flex-col gap-1">
              {items.map((item) => (
                <WorkCard key={item.id} item={item} state={state} />
              ))}
            </ul>
          </Fragment>
        ))}
      </div>
      <AssetWarning />
    </>
  );
}

/** この作品の素材1つのカード。入れ替えるときは、もとの素材の下に新しい素材を並べる */
function WorkCard({ item, state }: { item: AssetItem; state: AssetsNow }) {
  const { base, wishes } = state;
  const { id, name } = item;
  const inUse = base.used.has(id);
  const removed = wishes.imports[id] === false;
  const to = wishes.swaps[id];
  const staged = to || Object.hasOwn(wishes.imports, id);
  const undo = to ? "swaps" : removed ? "imports" : null;
  return (
    <li
      className={cx("overflow-hidden rounded-lg border", staged ? "border-accent" : "border-line")}
      data-id={id}
      data-staged={staged || undefined}
    >
      <AssetPart
        item={item}
        off={Boolean(undo)}
        pick={
          inUse && !undo
            ? { title: "入れ替える", onClick: () => openPicker("swap", { id }) }
            : undefined
        }
        button={
          undo ? (
            <UndoButton name={name} onClick={() => undoWish(undo, id)} />
          ) : (
            <IconButton
              name="remove"
              title={
                inUse ? "ゲームで使っているので、取り込みをやめられません" : "取り込みをやめる"
              }
              label={`${name}: 取り込みをやめる`}
              disabled={inUse}
              onClick={() => stopImport(id)}
            />
          )
        }
      >
        {!undo && <StandIn id={id} state={state} />}
      </AssetPart>
      {to && (
        <AssetPart
          item={describeAsset(to)}
          swapped
          note="↓ 入れ替え"
          pick={{ title: "選び直す", onClick: () => openPicker("swap", { id, value: to }) }}
        >
          <StandIn id={to} state={state} />
        </AssetPart>
      )}
    </li>
  );
}

/** カードの中の、素材1つ分。ここを押すと、その素材の名前をコピーする */
function AssetPart(props: {
  item: AssetItem;
  /** 入れ替える前の素材・取り込みをやめる素材（薄くする） */
  off?: boolean;
  /** 入れ替えたあとの素材 */
  swapped?: boolean;
  note?: string;
  pick?: Pick;
  button?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const { item, off, swapped, note, pick, button, children } = props;
  return (
    <div
      {...copyOnClick(item, cx("px-2 py-1.5", swapped && "border-t border-dashed border-quiet"))}
      data-part={item.id}
    >
      {note && <div className="mb-1.5 text-[13px] text-accent">{note}</div>}
      <AssetLine item={item} pick={pick} off={off}>
        {button}
      </AssetLine>
      {children}
    </div>
  );
}

/** 今のコードに合わせるボタン（変更をやめる） */
function UndoButton(props: { name: string; title?: string; onClick: () => void }) {
  const { name, title = "やめて、今のコードに合わせる", onClick } = props;
  return <IconButton name="undo" title={title} label={`${name}: 元に戻す`} onClick={onClick} />;
}

/** オリジナル素材の下に、提出した作品での代わりを出す */
function StandIn({ id, state: { base, wishes, now } }: { id: string; state: AssetsNow }) {
  if (!OWN_ID_RE.test(id)) return null;
  const value = now.standIns[id] ?? defaultStandIn(id);
  const changed = Object.hasOwn(base.standIns, id) && Object.hasOwn(wishes.standIns, id);
  return (
    <StandInLine
      item={standInOf(id, value).item}
      changed={changed}
      pick={{ title: "代わりを選ぶ", onClick: () => openPicker("standin", { id, value }) }}
    >
      {changed && (
        <UndoButton
          name={`${describeAsset(id).name}の代わり`}
          title={`やめて、今のコードの代わり（${standInOf(id, base.standIns[id]).text}）に合わせる`}
          onClick={() => undoWish("standIns", id)}
        />
      )}
    </StandInLine>
  );
}
