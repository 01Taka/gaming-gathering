// 素材1つを見せる行（素材の絵・試し聞き・名前・ボタン）
import type { ReactNode } from "react";

import { ICONS, playItem } from "./asset-rows.js";
import type { describeAsset } from "./asset-store.js";
import { copyText } from "./ui.js";

export type AssetItem = ReturnType<typeof describeAsset>;

function Icon({ name }: { name: keyof typeof ICONS }) {
  const svg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
  return (
    <span className="line-icon" aria-hidden="true" dangerouslySetInnerHTML={{ __html: svg }} />
  );
}

/** 絵だけのボタン。title はマウスを乗せたときに出す言葉、label は読み上げ用の名前 */
function IconButton(props: {
  name: keyof typeof ICONS;
  title: string;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="icon"
      title={props.title}
      aria-label={props.label}
      onClick={props.onClick}
    >
      <Icon name={props.name} />
    </button>
  );
}

/** 素材の名前をコピーするボタン */
export function CopyName({ item }: { item: AssetItem }) {
  return (
    <IconButton
      name="copy"
      title="名前をコピー"
      label={`${item.name}: 名前をコピー`}
      onClick={() => copyText(item.name, "asset")}
    />
  );
}

/** 素材の絵（音なら🔊、画像ならその画像、色なら四角、絵文字ならその絵文字） */
function Picture({ item }: { item: AssetItem }) {
  if (item.source === "color") return <span className="pic" style={{ background: item.name }} />;
  let look: ReactNode;
  if (item.source === "emoji") look = <span className="pic-emoji">{item.id}</span>;
  else if (item.kind === "sound") look = "🔊";
  else if (item.src) look = <img src={item.src} alt="" loading="lazy" />;
  else look = "?";
  return <span className="pic">{look}</span>;
}

/** meta は名前の下に出す小さな文字、children は行の右に並べるボタン */
export function AssetLine(props: {
  item: AssetItem;
  meta?: string;
  lead?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  const { item, meta = item.meta, lead, className = "", children } = props;
  const missing = item.source === "missing";
  return (
    <div className={`asset-line ${className}`.trim()}>
      {lead}
      <Picture item={item} />
      {item.kind === "sound" && !missing && (
        <IconButton
          name="play"
          title="聞いてみる"
          label={`${item.name} を聞いてみる`}
          onClick={() => playItem(item)}
        />
      )}
      <div className="asset-info">
        <span className="asset-name">
          {missing ? `${item.id}（ファイルがありません）` : item.name}
        </span>
        {meta && <span className="meta">{meta}</span>}
      </div>
      {children}
    </div>
  );
}
