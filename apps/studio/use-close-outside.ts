import { useEffect, useRef } from "react";

/** 外を押したら閉じる details。onScroll なら、画面が動いたときも閉じる（置いた場所がずれるので） */
export function useCloseOutside({ onScroll = false } = {}) {
  const details = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = () => {
      if (details.current) details.current.open = false;
    };
    const click = (e: MouseEvent) => {
      if (!details.current?.contains(e.target as Node)) close();
    };
    document.addEventListener("click", click);
    if (onScroll) document.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("click", click);
      document.removeEventListener("scroll", close, true);
    };
  }, [onScroll]);
  return details;
}
