// 制作ページで何度も使う、見た目の部品（ボタン・タブ・見出し・囲み）
import type { ComponentProps, ReactNode } from "react";

import { Tip } from "./Tip.tsx";

/** 使うクラスだけをつなげる */
export const cx = (...names: (string | false | null | undefined)[]) =>
  names.filter(Boolean).join(" ");

// ---------------- ボタン ----------------

const LOOKS = {
  plain: "border-line bg-panel hover:enabled:border-accent",
  /** その画面で、いちばん押してほしいもの */
  primary: "border-accent bg-accent font-bold text-white hover:enabled:brightness-110",
  danger: "border-danger bg-danger font-bold text-white hover:enabled:brightness-110",
  /** 目立たせない */
  link: "border-transparent text-[13px] text-quiet underline hover:enabled:text-ink",
};
const SIZES = {
  small: "px-2.5 py-1 text-[13px] max-lg:py-2.5",
  normal: "px-3.5 py-1.5 max-lg:py-2",
  big: "px-6 py-2.5 text-lg",
};

type ButtonStyle = { look?: keyof typeof LOOKS; size?: keyof typeof SIZES };

/** ボタンの形をしたもの（label や summary にも使う） */
export const buttonClass = ({ look = "plain", size = "normal" }: ButtonStyle = {}) =>
  cx(
    "inline-block cursor-pointer rounded-lg border transition-colors",
    "disabled:cursor-default disabled:opacity-50",
    LOOKS[look],
    SIZES[size],
  );

export function Button({
  look,
  size,
  className,
  ...props
}: ButtonStyle & ComponentProps<"button">) {
  return <button type="button" className={cx(buttonClass({ look, size }), className)} {...props} />;
}

/** いくつかから1つを選ぶ、つながったボタン */
export function Segments<T extends string>(props: {
  id?: string;
  label: string;
  items: readonly (readonly [T, string])[];
  value: T;
  onSelect: (value: T) => void;
}) {
  const { id, label, items, value, onSelect } = props;
  return (
    <div
      id={id}
      className="flex rounded-lg border border-line bg-bg p-1"
      role="radiogroup"
      aria-label={label}
    >
      {items.map(([name, text]) => (
        <button
          key={name}
          type="button"
          role="radio"
          data-value={name}
          aria-checked={name === value}
          className={cx(
            "flex-1 cursor-pointer rounded-md px-3 py-1.5 max-lg:py-2",
            name === value ? "bg-panel font-bold text-accent shadow-sm" : "text-quiet",
          )}
          onClick={() => onSelect(name)}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

// ---------------- タブ ----------------

/** 上に付くタブ1つ。下の TabPanel とつながって見える */
export function Tab({
  selected,
  className,
  ...props
}: { selected: boolean } & ComponentProps<"button">) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      className={cx(
        "-mb-px cursor-pointer rounded-t-lg border px-3.5 py-2",
        "max-lg:relative max-lg:mb-0 max-lg:flex-1 max-lg:rounded-md max-lg:border-0 max-lg:px-1 max-lg:py-2.5 max-lg:text-sm",
        selected
          ? "border-line border-b-panel bg-panel font-bold max-lg:text-accent max-lg:shadow-sm"
          : "border-transparent text-quiet hover:text-ink",
        className,
      )}
      {...props}
    />
  );
}

/** スマホの幅では、つながったボタンの形にする */
export const Tabs = ({ className, children }: { className?: string; children: ReactNode }) => (
  <nav
    className={cx(
      "z-1 flex flex-wrap max-lg:mb-3 max-lg:flex-nowrap max-lg:rounded-lg max-lg:bg-line/60 max-lg:p-1",
      className,
    )}
    role="tablist"
  >
    {children}
  </nav>
);

export function TabPanel({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      role="tabpanel"
      className={cx(
        "flex min-h-0 flex-1 flex-col overflow-auto rounded-xl rounded-tl-none border border-line bg-panel p-4",
        "max-lg:overflow-visible max-lg:rounded-none max-lg:border-0 max-lg:bg-transparent max-lg:p-0",
        className,
      )}
      {...props}
    />
  );
}

// ---------------- 見出し・囲み ----------------

/** 見出し（h2・h3）と、その右の ⓘ とボタン */
export function Heading(props: {
  title: ReactNode;
  tip?: ReactNode;
  small?: boolean;
  children?: ReactNode;
}) {
  const { title, tip, small, children } = props;
  return (
    <div className="row">
      {small ? <h3>{title}</h3> : <h2>{title}</h2>}
      {tip && <Tip>{tip}</Tip>}
      {children && <div className="row ml-auto">{children}</div>}
    </div>
  );
}

const TONES = {
  plain: "border-line bg-bg",
  info: "border-accent bg-accent-soft",
  ok: "border-ok bg-ok-soft",
  warn: "border-warn/60 bg-warn-soft",
  danger: "border-danger bg-danger-soft",
};

/** 知らせ・警告などの囲み */
export function Box({
  tone = "plain",
  className,
  ...props
}: { tone?: keyof typeof TONES } & ComponentProps<"div">) {
  return <div className={cx("rounded-lg border px-3.5 py-3", TONES[tone], className)} {...props} />;
}

/** チェックボックスや選択欄と、その言葉 */
export function InlineLabel({ className, ...props }: ComponentProps<"label">) {
  return (
    <label
      className={cx(
        "inline-flex items-center gap-1.5 text-sm select-none max-lg:min-h-10",
        className,
      )}
      {...props}
    />
  );
}
