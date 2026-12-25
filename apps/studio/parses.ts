const checked = new Map<string, boolean>();

/** コードに文法エラーがないか（実行はしない。new Function は組み立てるだけで呼ばない）。空のコードは false */
export function parses(code: string): boolean {
  let ok = checked.get(code);
  if (ok === undefined) {
    ok = Boolean(code.trim());
    try {
      new Function(code);
    } catch {
      ok = false;
    }
    checked.set(code, ok);
  }
  return ok;
}
