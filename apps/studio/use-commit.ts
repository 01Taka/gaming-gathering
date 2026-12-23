import { type ChangeEvent, type KeyboardEvent, useState } from "react";

/**
 * 書き終わったとき（欄の外を押したときと、1行の欄で Enter を押したとき）に変える入力欄。
 * 書いているあいだだけ自分の文字を持ち、終わったら value（今の値）に戻る
 */
export function useCommit(value: string, onCommit: (text: string) => void) {
  const [typed, setTyped] = useState<string | null>(null);
  const text = typed ?? value;
  function done() {
    setTyped(null);
    if (text.trim() !== value) onCommit(text.trim());
  }
  return {
    value: text,
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setTyped(e.target.value),
    onBlur: done,
    onKeyDown: (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const oneLine = e.currentTarget.tagName === "INPUT";
      if (oneLine && e.key === "Enter" && !e.nativeEvent.isComposing) done();
    },
  };
}
