import { buttonClass, cx } from "./kit.tsx";
import { useCloseOutside } from "./use-close-outside.ts";

const AI_SITES = [
  ["ChatGPT", "https://chatgpt.com/"],
  ["Gemini", "https://gemini.google.com/app"],
  ["Claude", "https://claude.ai/new"],
];

/** 「AIを開く」。選んだら閉じる（外を押したときも閉じる） */
export function OpenAi(props: {
  id: string;
  /** 上に開く */
  up?: boolean;
  /** 右の端にそろえて開く */
  right?: boolean;
  className?: string;
  buttonClassName?: string;
}) {
  const { id, up, right, className, buttonClassName } = props;
  const menu = useCloseOutside();
  return (
    <details className={cx("relative", className)} id={id} ref={menu}>
      <summary
        className={cx(
          buttonClass(),
          "list-none",
          up && "flex! items-center justify-center",
          buttonClassName,
        )}
      >
        AIを開く {up ? "▴" : "▾"}
      </summary>
      <div
        className={cx(
          "absolute z-5 flex min-w-36 flex-col rounded-lg border border-line bg-panel p-1 shadow-lg",
          right ? "right-0" : "left-0",
          up ? "bottom-full mb-1" : "top-full mt-1",
        )}
      >
        {AI_SITES.map(([name, url]) => (
          <a
            key={name}
            className="rounded-md px-2.5 py-2 text-ink no-underline hover:bg-accent-soft"
            href={url}
            target="_blank"
            rel="noopener"
            onClick={() => {
              if (menu.current) menu.current.open = false;
            }}
          >
            {name}
          </a>
        ))}
      </div>
    </details>
  );
}
