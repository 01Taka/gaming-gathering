// 素材1つを見せる部品（素材の絵・試し聞き・名前・ボタン）。素材エディタ・素材を選ぶ画面・開発エディタで共通に使う
import type { MouseEvent, ReactNode } from "react";

import type { AssetItem } from "./asset-store.ts";
import { playItem } from "./play-item.ts";
import { copyText } from "./ui.js";

/** 線の絵（24×24）の中身 */
const ICONS = {
  play: <path d="M7 4v16l13-8z" fill="currentColor" stroke="none" />,
  swap: <path d="M7 4 3 8l4 4M3 8h18M17 12l4 4-4 4M21 16H3" />,
  remove: <path d="M6 6l12 12M18 6 6 18" />,
  copy: (
    <>
      <rect x="8" y="8" width="12" height="12" rx="2" />
      <path d="M4 16V6a2 2 0 0 1 2-2h10" />
    </>
  ),
  undo: <path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />,
};

function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <span className="line-icon" aria-hidden="true">
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {ICONS[name]}
      </svg>
    </span>
  );
}

/** 絵だけのボタン。title はマウスを乗せたときに出す言葉、label は読み上げ用の名前 */
export function IconButton(props: {
  name: keyof typeof ICONS;
  title: string;
  label: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="icon"
      title={props.title}
      aria-label={props.label}
      disabled={props.disabled}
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

/** 箱のうち、ボタンや入力欄のほかの場所を押すと、素材の名前をコピーする（箱に渡す属性） */
export function copyOnClick(item: AssetItem, className: string) {
  return {
    className: `${className} copyable`,
    title: "クリックで名前をコピー",
    onClick: (e: MouseEvent) => {
      if ((e.target as Element).closest("button, input, label")) return;
      if (!getSelection()?.isCollapsed) return; // ID などをなぞって選んだとき
      copyText(item.name, "asset");
    },
  };
}

/** 絵を押して、別の素材を選ぶ */
export type Pick = { title: string; onClick: () => void };

/** 素材の絵（音なら🔊、画像ならその画像、色なら四角、絵文字ならその絵文字）。pick があれば押せる */
function Picture({ item, pick }: { item: AssetItem; pick?: Pick }) {
  let look: ReactNode;
  if (item.source === "emoji") look = <span className="pic-emoji">{item.id}</span>;
  else if (item.source === "color") look = null;
  else if (item.kind === "sound") look = "🔊";
  else if (item.src) look = <img src={item.src} alt="" loading="lazy" />;
  else look = "?";
  const style = item.source === "color" ? { background: item.name } : undefined;
  if (!pick)
    return (
      <span className="pic" style={style}>
        {look}
      </span>
    );
  return (
    <button
      type="button"
      className="pic"
      style={style}
      title={pick.title}
      aria-label={`${item.name}: ${pick.title}`}
      onClick={pick.onClick}
    >
      {look}
      <Icon name="swap" />
    </button>
  );
}

/** meta は名前の下に出す小さな文字、lead は左に出す言葉、children は行の右に並べるボタン */
export function AssetLine(props: {
  item: AssetItem;
  meta?: string;
  pick?: Pick;
  lead?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  const { item, meta = item.meta, pick, lead, className = "", children } = props;
  const missing = item.source === "missing";
  return (
    <div className={`asset-line ${className}`.trim()}>
      {lead}
      <Picture item={item} pick={pick} />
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

/** オリジナル素材の下に出す、提出した作品での代わり */
export function StandInLine(props: {
  item: AssetItem;
  meta?: string;
  pick?: Pick;
  changed?: boolean;
  children?: ReactNode;
}) {
  const { changed, ...line } = props;
  return (
    <AssetLine
      {...line}
      className={changed ? "stand-in changed" : "stand-in"}
      lead={<span className="stand-in-label">代わり:</span>}
    />
  );
}
