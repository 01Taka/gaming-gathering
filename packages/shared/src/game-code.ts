// game.js に書いてある作品の情報（meta）と素材（imports・standIns）の読み書き。実行はしない

import type { ControlIcon } from "./controls.ts";

/** AI のメモ（中身は ai-answer.ts の parseNotes が読む） */
export const NOTES_RE = /\/\*\s*#GG-NOTES([\s\S]*?)\*\//;

/** メモの部分を取り除く（タイトルなどを読むときに、メモの中の文字を拾わないように） */
export function stripNotes(code: unknown): string {
  return String(code ?? "").replace(NOTES_RE, "");
}

/**
 * GG.defineGame({ の中の meta: { … }（制作ページが管理する作品の情報）。前にあるもの・meta・後ろに分かれる。
 * 前には { も } もないものだけを見るので、ゲームの中の meta とまちがえない
 */
const META_RE =
  /(GG\s*\.\s*defineGame\s*\(\s*\{[^{}]*?)([ \t]*\bmeta\s*:\s*\{(?:[^{}"'`]|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)*\}[ \t]*,?[ \t]*\n?)/;

/** meta の項目（書く順番）。ver だけが数字で、ほかは文字 */
const META_KEYS = ["ver", "author", "title", "slug", "description"] as const;

/** 作品の情報。書いていない文字は ""、書いていない数字は null */
export type GameMeta = {
  /** 作品ID */
  id: string;
  /** 書いてあるままの値（正しいとは限らない）。なければ null */
  controls: unknown;
  timeLimit: number | null;
  ver: number | null;
  author: string;
  title: string;
  slug: string;
  description: string;
};
type MetaFields = Partial<Pick<GameMeta, (typeof META_KEYS)[number]>>;

/** \" や \\、\n のような書き方を、もとの文字に戻す（ほかはそのまま） */
const unescapeText = (text: string) =>
  text.replace(/\\(["'`\\n])/g, (_, c) => (c === "n" ? "\n" : c));

/** key: "文字" の値を読む */
function pickText(code: string, key: string): string {
  const m = new RegExp(`\\b${key}\\s*:\\s*(["'\`])((?:\\\\.|(?!\\1).)*)\\1`).exec(code);
  return m ? unescapeText(m[2]) : "";
}

type ControlsAt = {
  /** 書いてあるままの値。ないとき・読み取れないときは null */
  value: unknown;
  /** 説明の文字の場所（引用符もふくむ） */
  texts: { icon: string; from: number; to: number }[];
};

/** controls: の値（文字か、文字だけの { }）を読む */
function readControls(top: string): ControlsAt {
  // 文字の中の // はそのままにして、コメントだけを同じ長さの空白にする（場所がずれないように）
  const code = top.replace(
    /("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\/[^\n]*|\/\*[\s\S]*?\*\//g,
    (all: string, text: string | undefined) => text ?? " ".repeat(all.length),
  );
  const at = /["']?\bcontrols["']?\s*:\s*/.exec(code);
  const texts: ControlsAt["texts"] = [];
  if (!at) return { value: null, texts };
  let rest = code.slice(at.index + at[0].length);
  const eat = (re: RegExp) => {
    const m = re.exec(rest);
    if (m) rest = rest.slice(m[0].length);
    return m;
  };
  const value = (depth: number, icon: string): unknown => {
    const from = code.length - rest.length;
    const text = eat(/^(["'`])((?:\\.|(?!\1)[^\\])*)\1/);
    if (text) {
      texts.push({ icon, from, to: from + text[0].length });
      eat(/^\s+/);
      return unescapeText(text[2]);
    }
    if (depth > 1 || !eat(/^\{\s*/)) return undefined;
    const out: [string, unknown][] = [];
    while (!eat(/^\}\s*/)) {
      const key = eat(/^(["']?)(\w+)\1\s*:\s*/);
      const inside = key ? value(depth + 1, key[2]) : undefined;
      if (!key || inside === undefined) return undefined;
      out.push([key[2], inside]);
      if (!eat(/^,\s*/) && !rest.startsWith("}")) return undefined;
    }
    return Object.fromEntries(out);
  };
  return { value: value(0, "") ?? null, texts };
}

/** game.js から作品の情報（作品ID・使う操作・制限時間と、meta の中身）を読み取る（実行はしない） */
export function readMeta(source: unknown): GameMeta {
  const code = stripNotes(source);
  const meta = META_RE.exec(code)?.[2] ?? "";
  // meta の外は、最初の setup( などの関数の前までを見る。ゲームの中の値を、作品の情報とまちがえないように
  const top = hideMeta(code).split(/\b(?:setup|update|onTimeUp)\s*[(:]/)[0];
  const limit = /\btimeLimit\s*:\s*(\d+(?:\.\d+)?)/.exec(top);
  const ver = /\bver\s*:\s*(\d+)/.exec(meta);
  return {
    id: pickText(top, "gameId"),
    controls: readControls(top).value,
    timeLimit: limit ? Number(limit[1]) : null,
    ver: ver ? Number(ver[1]) : null,
    author: pickText(meta, "author"),
    title: pickText(meta, "title"),
    slug: pickText(meta, "slug"),
    description: pickText(meta, "description"),
  };
}

/** meta を外したコード（AI に送るとき・中身が同じか比べるとき） */
export function hideMeta(code: unknown): string {
  return String(code ?? "").replace(META_RE, "$1");
}

/**
 * AI に場所を伝えるための、line 行目（1から）とその前後の行。line 行目には → を付ける。
 * 行番号は meta の分だけ AI の持っているコードとずれるので、番号ではなくコードそのもので伝える。
 * 空の行と meta は入れない。line 行目がなければ ""
 */
export function linesAround(code: unknown, line: number): string {
  const lines = String(code ?? "")
    .replace(META_RE, (_, before: string, meta: string) => before + meta.replace(/[^\n]/g, ""))
    .split("\n")
    .map((text, i) => ({ text, here: i === line - 1 }))
    .filter((l) => l.text.trim());
  const at = lines.findIndex((l) => l.here);
  if (at < 0) return "";
  return lines
    .slice(Math.max(0, at - 2), at + 3)
    .map((l) => (l.here ? "→ " : "  ") + l.text)
    .join("\n");
}

/**
 * 作品の情報を書き換える（なければ足す）。gameId は GG.defineGame のすぐ中、ほかは meta に入る。
 * 値に undefined を渡した項目はさわらない。メモ（#GG-NOTES）の中は書き換えない。
 */
export function setMetaFields(
  source: unknown,
  { gameId, ...fields }: MetaFields & { gameId?: string },
): string {
  const code = String(source ?? "");
  const notes = NOTES_RE.exec(code);
  const head = notes ? code.slice(0, notes.index + notes[0].length) : "";
  const now = readMeta(code);
  let rest = hideMeta(code.slice(head.length));

  const id = gameId ?? now.id;
  const idRe = /(GG\s*\.\s*defineGame\s*\(\s*\{[^{}]*?\bgameId\s*:\s*)(["'`])[^"'`]*\2/;
  if (idRe.test(rest)) rest = rest.replace(idRe, (_m, pre: string) => pre + JSON.stringify(id));
  else if (gameId !== undefined)
    rest = insertLine(rest, "api\\s*:\\s*\\d+", `  gameId: ${JSON.stringify(id)},\n`);

  const lines = META_KEYS.map((key) => {
    const value = fields[key] ?? now[key];
    if (value === null || value === "") return "";
    return `    ${key}: ${key === "ver" ? Number(value) : JSON.stringify(String(value))},\n`;
  });
  return (
    head +
    insertLine(rest, "gameId\\s*:\\s*[\"'`][^\"'`]*[\"'`]", `  meta: {\n${lines.join("")}  },\n`)
  );
}

// ---------------- この作品の素材（imports と standIns） ----------------

const IMPORTS_RE =
  /(?<!\/\/[^\n]*)[ \t]*["']?\bimports["']?\s*:\s*\[([^[\]]*)\][ \t]*,?[ \t]*(?:\/\/[^\n]*)?\n?/;
const STAND_INS_RE =
  /(?<!\/\/[^\n]*)[ \t]*["']?\bstandIns["']?\s*:\s*\{([^{}]*)\}[ \t]*,?[ \t]*(?:\/\/[^\n]*)?\n?/;

const dropComments = (text: string) => text.replace(/\/\/[^\n]*/g, "");

/** コードを、メモなど・作品の情報（最初の setup( などの関数の前まで）・残り に分ける。meta は先に外しておく */
function splitTop(body: string): [string, string, string] {
  const notes = NOTES_RE.exec(body);
  const from = notes ? notes.index + notes[0].length : 0;
  const start = /GG\s*\.\s*defineGame\s*\(\s*\{/.exec(body.slice(from));
  if (!start) return [body, "", ""];
  const begin = from + start.index + start[0].length;
  const fn = body.slice(begin).search(/\b(?:setup|update|onTimeUp)\s*[(:]/);
  const end = fn < 0 ? body.length : begin + fn;
  return [body.slice(0, begin), body.slice(begin, end), body.slice(end)];
}

/** 代わりを選んでいない（または使えない値の）オリジナル素材の画像の色 */
export const DEFAULT_COLOR = { icon: "#000000", bg: "#ffffff" };

/** オリジナル素材の代わりの初期値。画像には必ず色が入り、音は null（無音） */
export function defaultStandIn(id: string): string | null {
  const colors: Record<string, string> = DEFAULT_COLOR;
  return colors[id.slice(0, id.indexOf("-"))] ?? null;
}

/** standIns に書いてあるとおりの [ID, 値]（空なら null） */
function writtenStandIns(code: unknown): [string, string | null][] {
  const top = splitTop(hideMeta(code))[1];
  const inner = dropComments(STAND_INS_RE.exec(top)?.[1] ?? "");
  const pairs = inner.matchAll(
    /["'`]([\w-]+)["'`]\s*:\s*(?:["'`]([^"'`\n]*)["'`]|null|undefined)/g,
  );
  return [...pairs].map((m) => [m[1], m[2]?.trim() || null]);
}

/** 代わりを null と書いてある画像の ID（null を使えるのは音だけ） */
export function nullImagesIn(code: unknown): string[] {
  return writtenStandIns(code)
    .filter(([id, to]) => to === null && defaultStandIn(id) !== null)
    .map(([id]) => id);
}

/** コードに書いてある、この作品の素材 */
export type GameAssets = {
  /** 取り込んだライブラリの素材 ID */
  imports: string[];
  /** 取り込んだオリジナル素材の ID → ファイルがないときに代わりに使うもの（素材ID・色・絵文字。無音なら null） */
  standIns: Record<string, string | null>;
};

/** コードに書いてある、この作品の素材を読む。画像の代わりに null と書いてあれば、初期値の色として読む */
export function readAssets(code: unknown): GameAssets {
  const top = splitTop(hideMeta(code))[1];
  const ids = dropComments(IMPORTS_RE.exec(top)?.[1] ?? "").matchAll(/["'`]([\w-]+)["'`]/g);
  return {
    imports: [...new Set([...ids].map((m) => m[1]))],
    standIns: Object.fromEntries(
      writtenStandIns(code).map(([id, to]) => [id, to ?? defaultStandIn(id)]),
    ),
  };
}

/** 操作の説明（controls）を書き換える。書いてある操作の、texts にある分だけを変える（キーは足さない・消さない） */
export function setControlTexts(
  source: unknown,
  texts: Partial<Record<ControlIcon, string>>,
): string {
  const code = String(source ?? "");
  const meta = META_RE.test(code) ? readMeta(code) : null;
  const [head, top, rest] = splitTop(hideMeta(code));
  const { value, texts: places } = readControls(top);
  if (value === null) return code;
  const news = new Map(Object.entries(texts));
  let out = top;
  // 後ろから変えれば、前の場所はずれない
  for (const { icon, from, to } of places.toReversed()) {
    const text = news.get(icon);
    if (text !== undefined) out = out.slice(0, from) + JSON.stringify(text) + out.slice(to);
  }
  if (out === top) return code;
  const body = head + out + rest;
  return meta ? setMetaFields(body, metaOnly(meta)) : body;
}

/** 取り込みの一覧（imports）だけを外したコード。使っていない素材まで、作品のファイルに入れないために使う */
export function hideImports(code: unknown): string {
  const [head, top, rest] = splitTop(String(code ?? ""));
  return head + top.replace(IMPORTS_RE, "") + rest;
}

/** この作品の素材（imports と standIns）を外したコード。ほかの場所で使っている素材を調べるときに使う */
export function hideAssets(source: unknown): string {
  const code = String(source ?? "");
  const meta = META_RE.test(code) ? readMeta(code) : null;
  const [head, top, rest] = splitTop(hideMeta(code));
  const body = head + top.replace(IMPORTS_RE, "").replace(STAND_INS_RE, "") + rest;
  return meta ? setMetaFields(body, metaOnly(meta)) : body;
}

function metaOnly({ ver, author, title, slug, description }: GameMeta): MetaFields {
  return { ver, author, title, slug, description };
}

/** コードに書く形（AI に見せるときも同じ形にする） */
export function assetFieldsText({ imports, standIns }: GameAssets): string {
  const block = (lines: string[]) =>
    lines.length ? `\n${lines.map((l) => `    ${l},\n`).join("")}  ` : "";
  const ids = imports.map((id) => JSON.stringify(id));
  const pairs = Object.entries(standIns).map(
    ([id, to]) => `${JSON.stringify(id)}: ${JSON.stringify(to)}`,
  );
  return `  imports: [${block(ids)}],\n  standIns: {${block(pairs)}},\n`;
}

/** この作品の素材を書き換える（なければ gameId の下に足す） */
export function setAssets(source: unknown, assets: Partial<GameAssets>): string {
  const code = String(source ?? "");
  if (!/GG\s*\.\s*defineGame\s*\(\s*\{/.test(code)) return code;
  const meta = META_RE.test(code) ? readMeta(code) : null;
  const body = hideMeta(hideAssets(code));
  const notes = NOTES_RE.exec(body);
  const at = notes ? notes.index + notes[0].length : 0;
  const text = assetFieldsText({ ...readAssets(code), ...assets });
  // gameId がまだないとき（AI が書き忘れた）は api の下。あとで足す gameId は、api のすぐ下に入る
  const after = readMeta(body).id ? "gameId\\s*:\\s*[\"'`][^\"'`]*[\"'`]" : "api\\s*:\\s*\\d+";
  const out = body.slice(0, at) + insertLine(body.slice(at), after, text);
  return meta ? setMetaFields(out, metaOnly(meta)) : out;
}

/** GG.defineGame({ の中の、after（正規表現）の項目の次の行に足す。なければ { のすぐ後ろ */
function insertLine(code: string, after: string, text: string): string {
  const start = "GG\\s*\\.\\s*defineGame\\s*\\(\\s*\\{";
  const line = new RegExp(`${start}[^{}]*?\\b${after}\\s*,[ \\t]*(?://[^\\n]*)?\\n`);
  if (line.test(code)) return code.replace(line, (m) => m + text);
  return code.replace(new RegExp(`${start}[ \\t]*\\n?`), (m) => `${m.trimEnd()}\n${text}`);
}
