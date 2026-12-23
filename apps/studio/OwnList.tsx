// 素材を選ぶ画面の「オリジナル素材」: ライブラリと同じように、フォルダごとに並べる
import { type ReactNode, useState } from "react";

import { formatSize, type Genre, GENRES } from "../../packages/shared/src/index.ts";
import { describeAsset, lib, ownAssets } from "./asset-store.ts";
import { AssetLine, copyOnClick } from "./AssetLine.tsx";
import type { OwnAsset } from "./db.ts";
import { Group } from "./Group.tsx";
import { deleteOwn, editOwn, removeFolder, useOwnAdd } from "./own-add.ts";
import { foldersOf, LABEL_MAX, uniqueLabel } from "./own-assets.ts";
import { usePicker } from "./picker-state.ts";
import { Tip } from "./Tip.tsx";

/** actionFor は、行の右のボタン（取り込むなど）を作る関数 */
export function OwnList(props: { genre: Genre; actionFor: (id: string) => ReactNode }) {
  const { genre, actionFor } = props;
  const { label } = GENRES[genre];
  const assets = ownAssets
    .filter((a) => a.genre === genre)
    .sort((a, b) => a.label.localeCompare(b.label, "ja", { numeric: true }));
  const folders = foldersOf(assets, genre);
  const total = ownAssets.reduce((n, a) => n + a.size, 0);
  const sites = (lib.sites[genre] ?? []).filter((s) => s.url.startsWith("https://"));
  return (
    <div id="own-view">
      <div className="row">
        <button
          type="button"
          className="primary"
          id="own-add"
          onClick={() => useOwnAdd.setState({ adding: genre })}
        >
          ＋ {label}を追加
        </button>
        <Tip>
          自分で用意した音や画像です。追加・削除・名前・フォルダは、その場で保存されます。追加した素材には、
          <code>se-mine-k7q2xm</code>{" "}
          のような素材IDが付き、このブラウザのどの作品でも同じIDで使えます。
          <br />
          ファイルはこのブラウザの中だけに残り、提出した作品には入りません。画像: png jpg gif
          webp（2MBまで）、音: mp3 ogg wav m4a（5MBまで）。
        </Tip>
      </div>
      {assets.length === 0 && (
        <p className="note" id="own-empty">
          オリジナルの{label}はまだありません。
        </p>
      )}
      <div className="lib-groups" id="own-list">
        {assets.length > 0 && (
          <Section
            openKey={`own:${genre}:all`}
            name="all"
            title="すべてのオリジナル素材"
            assets={assets}
            actionFor={actionFor}
            atFirst
          />
        )}
        {folders.map((folder) => (
          <Section
            key={folder}
            openKey={`own:${genre}:folder:${folder}`}
            name={`folder:${folder}`}
            title={folder}
            assets={assets.filter((a) => a.folder === folder)}
            actionFor={actionFor}
            footer={
              <div className="row">
                <button type="button" onClick={() => removeFolder(genre, folder)}>
                  このフォルダを削除（素材は残す）
                </button>
              </div>
            }
          />
        ))}
      </div>
      {/* フォルダの入力欄に出す候補（追加する画面でも使う） */}
      <datalist id="own-folders">
        {folders.map((folder) => (
          <option key={folder} value={folder} />
        ))}
      </datalist>
      <p className="meta" id="asset-total">
        {ownAssets.length > 0 &&
          `オリジナル素材 全部で ${ownAssets.length} 個・合計 ${formatSize(total)}（このブラウザの中だけに保存）`}
      </p>
      <details className="sites-box">
        <summary>おすすめのサイト（CC0 の素材）</summary>
        <ul className="sites" id="lib-sites">
          {sites.map((s) => (
            <li key={s.url}>
              <a href={s.url} target="_blank" rel="noopener">
                {s.name}
              </a>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

function Section(props: {
  openKey: string;
  name: string;
  title: string;
  assets: OwnAsset[];
  actionFor: (id: string) => ReactNode;
  atFirst?: boolean;
  footer?: ReactNode;
}) {
  const { assets, actionFor, title, ...group } = props;
  return (
    <Group {...group} title={`${title}（${assets.length}）`}>
      {() =>
        assets.map((a) => (
          <OwnCard key={a.id} asset={a} editKey={`${group.openKey}:${a.id}`}>
            {actionFor(a.id)}
          </OwnCard>
        ))
      }
    </Group>
  );
}

/** オリジナル素材1つ。「✎」は「すべて」とフォルダの両方に出るので、開いている行は欄ごとに覚える */
function OwnCard(props: { asset: OwnAsset; editKey: string; children: ReactNode }) {
  const { asset, editKey, children } = props;
  const editing = usePicker((s) => s.editing === editKey);
  const item = describeAsset(asset.id);
  return (
    <li {...copyOnClick(item, "asset")} data-id={asset.id}>
      <AssetLine item={item} meta={`${asset.id}・${formatSize(asset.size)}`}>
        {children}
        <button
          type="button"
          className="icon"
          title="名前・フォルダ・削除"
          aria-label={`${asset.label} の名前やフォルダを変える・削除する`}
          aria-expanded={editing}
          onClick={() => usePicker.setState({ editing: editing ? "" : editKey })}
        >
          ✎
        </button>
      </AssetLine>
      {editing && <OwnEditor asset={asset} />}
    </li>
  );
}

/** 「✎」で開く欄: 名前・フォルダ・削除 */
function OwnEditor({ asset }: { asset: OwnAsset }) {
  const others = ownAssets.filter((o) => o.id !== asset.id);
  return (
    <div className="asset-opts">
      <EditField
        key={`label:${asset.label}`}
        label="名前"
        value={asset.label}
        onChange={(v) => v && editOwn(asset, { label: uniqueLabel(v, others) })}
      />
      <EditField
        key={`folder:${asset.folder}`}
        label="フォルダ"
        value={asset.folder}
        list="own-folders"
        placeholder="なし"
        onChange={(v) => editOwn(asset, { folder: v })}
      />
      <button type="button" className="danger" onClick={() => deleteOwn(asset)}>
        🗑 削除
      </button>
    </div>
  );
}

/** 書き終わったとき（Enter か、欄の外を押したとき）に変える入力欄 */
function EditField(props: {
  label: string;
  value: string;
  list?: string;
  placeholder?: string;
  onChange: (value: string) => void;
}) {
  const { label, value, onChange, ...input } = props;
  const [text, setText] = useState(value);
  function done() {
    const next = text.trim();
    if (next !== value) onChange(next);
    if (!next) setText(value);
  }
  return (
    <label>
      {label}
      <input
        {...input}
        maxLength={LABEL_MAX}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={done}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) done();
        }}
      />
    </label>
  );
}
