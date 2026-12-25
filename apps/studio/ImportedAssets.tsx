import { Fragment, useState } from "react";

import { importedAssets } from "./asset-state.ts";
import { type AssetItem, standInOf } from "./asset-store.ts";
import { AssetLine, CopyName, StandInLine } from "./AssetLine.tsx";
import { stopSound } from "./play-item.ts";
import { useStudio } from "./state.ts";

/** ID を出さない（素材の名前だけを見せる） */
const metaOf = ({ id, meta }: AssetItem) => (meta === id ? "" : meta);

/** 素材1つ。オリジナル素材の代わり（standIn）は、押したときだけ出す */
function Card({ item, standIn }: { item: AssetItem; standIn?: AssetItem }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="rounded-lg border border-line px-1.5 py-0.5" data-id={item.id}>
      <AssetLine item={item} meta={metaOf(item)}>
        {standIn && (
          <button
            type="button"
            className="flex-none cursor-pointer px-1.5 py-1 text-[13px] text-accent"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? "代わり ▴" : "代わり ▾"}
          </button>
        )}
        <CopyName item={item} />
      </AssetLine>
      {standIn && open && (
        <StandInLine item={standIn} meta={metaOf(standIn)}>
          <CopyName item={standIn} />
        </StandInLine>
      )}
    </li>
  );
}

/**
 * 「素材に関する依頼」に出す、今のコードに取り込んである素材と代わりの一覧。
 * 名前を確かめるためのもので、編集はできない
 */
export function ImportedAssets() {
  // 中身は、開いている作品と読み込んだ素材で決まる
  useStudio((s) => s.draft.code);
  useStudio((s) => s.assetsRead);
  const { genres, standIns } = importedAssets();
  const count = genres.reduce((n, { items }) => n + items.length, 0);
  return (
    <details
      className="mt-2 rounded-lg border border-line [--pic:28px]"
      id="imported"
      onToggle={(e) => e.currentTarget.open || stopSound()}
    >
      <summary className="px-2.5 py-2" id="imported-title">
        取り込んだ素材（{count} 個）
      </summary>
      {count === 0 && (
        <p className="note px-2.5 pb-2" id="imported-empty">
          取り込んだ素材は、まだありません。
        </p>
      )}
      <div className="max-h-75 overflow-y-auto px-2.5 pb-2 empty:hidden" id="imported-list">
        {genres.map(({ genre, label, items }) => (
          <Fragment key={genre}>
            <h3 className="mt-2 mb-1 text-sm">
              {label}（{items.length}）
            </h3>
            <ul className="flex flex-col gap-1">
              {items.map((item) => (
                <Card
                  key={item.id}
                  item={item}
                  standIn={
                    Object.hasOwn(standIns, item.id)
                      ? standInOf(item.id, standIns[item.id]).item
                      : undefined
                  }
                />
              ))}
            </ul>
          </Fragment>
        ))}
      </div>
    </details>
  );
}
