// 素材1つを見せる部品（素材の絵・試し聞き・名前・ボタン）。素材エディタ・素材を選ぶ画面・開発エディタで共通に使う
import { type MouseEvent, type ReactNode, useEffect } from "react";

import type { AssetItem } from "./asset-store.ts";
import { Button, cx } from "./kit.tsx";
import { playItem, stopSound, useSound } from "./play-item.ts";
import { copyText } from "./ui.ts";

/** 線の絵（24×24）の中身 */
const ICONS = {
  play: <path d="M7 4v16l13-8z" fill="currentColor" stroke="none" />,
  stop: <path d="M6 6h12v12H6z" fill="currentColor" stroke="none" />,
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
    <span className="flex" aria-hidden="true">
      <svg
        className="size-4.5"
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
    <Button
      className="inline-flex size-9 max-lg:size-10 flex-none items-center justify-center p-0!"
      data-ui="icon"
      title={props.title}
      aria-label={props.label}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      <Icon name={props.name} />
    </Button>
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
    className: cx("cursor-copy hover:not-has-[button:hover]:bg-accent-soft", className),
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

/** 絵の大きさは、置く場所が --pic で決める */
const PICTURE =
  "relative flex size-(--pic,40px) flex-none items-center justify-center overflow-hidden rounded-md border border-transparent bg-bg text-xl";

/** 素材の絵（音なら🔊、画像ならその画像、色なら四角、絵文字ならその絵文字）。pick があれば押せる */
function Picture({ item, pick }: { item: AssetItem; pick?: Pick }) {
  let look: ReactNode;
  if (item.source === "emoji") look = <span className="text-[1.25em] leading-none">{item.id}</span>;
  else if (item.source === "color") look = null;
  else if (item.kind === "sound") look = "🔊";
  else if (item.src)
    look = (
      <img className="max-h-full max-w-full object-contain" src={item.src} alt="" loading="lazy" />
    );
  else look = "?";
  const style = item.source === "color" ? { background: item.name } : undefined;
  if (!pick)
    return (
      <span className={PICTURE} data-ui="pic" style={style}>
        {look}
      </span>
    );
  return (
    <button
      type="button"
      className={cx(PICTURE, "group cursor-pointer border-accent/50 shadow-sm")}
      data-ui="pic"
      style={style}
      title={pick.title}
      aria-label={`${item.name}: ${pick.title}`}
      onClick={pick.onClick}
    >
      {look}
      <span className="absolute inset-0 flex items-center justify-center bg-accent text-white opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100">
        <Icon name="swap" />
      </span>
    </button>
  );
}

/** 試し聞きのボタン。鳴っているあいだは、止めるボタンになる */
function PlayButton({ item }: { item: AssetItem }) {
  const { id } = item;
  const playing = useSound((s) => s.id === id);
  // 行が消えると止められなくなるので、いっしょに止める
  useEffect(
    () => () => {
      if (useSound.getState().id === id) stopSound();
    },
    [id],
  );
  return (
    <IconButton
      name={playing ? "stop" : "play"}
      title={playing ? "止める" : "聞いてみる"}
      label={`${item.name} を${playing ? "止める" : "聞いてみる"}`}
      onClick={() => (playing ? stopSound() : playItem(item))}
    />
  );
}

/** meta は名前の下に出す小さな文字、lead は左に出す言葉、children は行の右に並べるボタン */
export function AssetLine(props: {
  item: AssetItem;
  meta?: string;
  pick?: Pick;
  lead?: ReactNode;
  /** 絵と名前を薄くする */
  off?: boolean;
  /** 提出した作品での代わり */
  standIn?: boolean;
  changed?: boolean;
  children?: ReactNode;
}) {
  const { item, meta = item.meta, pick, lead, off, standIn, changed, children } = props;
  const missing = item.source === "missing";
  return (
    <div
      className={cx("flex items-center gap-2", standIn && "mt-1.5 pl-5 [--pic:32px]")}
      data-ui={standIn ? "stand-in" : "asset-line"}
      data-changed={changed || undefined}
    >
      {lead}
      <div className={cx("flex min-w-0 flex-1 items-center gap-2", off && "opacity-40 grayscale")}>
        <Picture item={item} pick={pick} />
        {item.kind === "sound" && !missing && <PlayButton item={item} />}
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="wrap-anywhere" data-ui="asset-name">
            {missing ? `${item.id}（ファイルがありません）` : item.name}
          </span>
          {meta && (
            <span className="text-xs text-quiet" data-ui="asset-meta">
              {meta}
            </span>
          )}
        </div>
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
  const { changed } = props;
  return (
    <AssetLine
      {...props}
      standIn
      lead={
        <span
          className={cx("flex-none text-[13px]", changed ? "font-bold text-accent" : "text-quiet")}
        >
          代わり:
        </span>
      }
    />
  );
}
