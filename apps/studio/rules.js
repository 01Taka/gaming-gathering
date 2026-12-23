// 制作ページ・提出チェック（GitHub Actions）・ビルドで共通に使う決まりごと

/** 使える素材の拡張子と種類 */
export const ASSET_TYPES = {
  png: { kind: "image", mime: "image/png" },
  jpg: { kind: "image", mime: "image/jpeg" },
  jpeg: { kind: "image", mime: "image/jpeg" },
  gif: { kind: "image", mime: "image/gif" },
  webp: { kind: "image", mime: "image/webp" },
  mp3: { kind: "sound", mime: "audio/mpeg" },
  ogg: { kind: "sound", mime: "audio/ogg" },
  wav: { kind: "sound", mime: "audio/wav" },
  m4a: { kind: "sound", mime: "audio/mp4" },
};

/** 素材の名前（コードの中で使う名前）。半角の小文字・数字・_ - だけ */
export const ASSET_NAME_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;

// 大きさの上限（仮の値。文化祭PCでの読み込み時間を見て調整する）
export const LIMITS = {
  code: 200 * 1024,
  cover: 300 * 1024,
  image: 2 * 1024 * 1024,
  sound: 5 * 1024 * 1024,
  total: 15 * 1024 * 1024,
  assetCount: 40,
  // オリジナル素材（全作品で共有）の数。1つの作品に取り込めるのは assetCount まで
  ownCount: 300,
};

export function extOf(fileName) {
  const m = /\.([A-Za-z0-9]+)$/.exec(fileName);
  return m ? m[1].toLowerCase() : "";
}

export function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** 操作の種類の名前 */
export const CONTROL_KINDS = {
  move: "移動（矢印・WASD）",
  space: "スペース",
  shift: "シフト",
  mouse: "マウス・タッチ",
};

/** 作品が使う操作のテンプレート（game.js の controls）。エンジンの controls.ts と同じにする */
export const CONTROLS = {
  space: ["space"],
  mouse: ["mouse"],
  move: ["move"],
  "move-space": ["move", "space"],
  "move-space-shift": ["move", "space", "shift"],
  "space-shift": ["space", "shift"],
  "space-mouse": ["space", "mouse"],
  "move-mouse": ["move", "mouse"],
  all: ["move", "space", "shift", "mouse"],
};

/** 作品が使う操作の種類。書いていない・まちがっているときは全部 */
export function controlKinds(controls) {
  return Object.hasOwn(CONTROLS, controls) ? CONTROLS[controls] : CONTROLS.all;
}

/** 画面に出す文（例「移動（矢印・WASD）・スペース」） */
export function controlsText(controls) {
  return controlKinds(controls)
    .map((k) => CONTROL_KINDS[k])
    .join("・");
}

/** 操作の種類ごとの、キーの絵に書く文字。エンジンの controls.ts と同じ */
export const KEY_LABELS = {
  move: ["←", "→", "↑", "↓"],
  space: ["スペース"],
  shift: ["シフト"],
  mouse: ["マウス"],
};

/** 使う操作を、キーの絵に書く文字にする */
export const keyLabels = (controls) => controlKinds(controls).flatMap((k) => KEY_LABELS[k]);

/** 今の操作に kind を足せる、いちばん少ないテンプレート */
export function controlsWith(controls, kind) {
  const need = [...controlKinds(controls), kind];
  return Object.keys(CONTROLS)
    .filter((name) => need.every((k) => CONTROLS[name].includes(k)))
    .sort((a, b) => CONTROLS[a].length - CONTROLS[b].length)[0];
}

/**
 * GG.defineGame({ の中の meta: { … }（制作ページが管理する作品の情報）。前にあるもの・meta・後ろに分かれる。
 * 前には { も } もないものだけを見るので、ゲームの中の meta とまちがえない
 */
const META_RE =
  /(GG\s*\.\s*defineGame\s*\(\s*\{[^{}]*?)([ \t]*\bmeta\s*:\s*\{(?:[^{}"'`]|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)*\}[ \t]*,?[ \t]*\n?)/;

/** meta の項目（書く順番）。ver だけが数字で、ほかは文字 */
const META_KEYS = ["ver", "author", "title", "slug", "howToPlay"];

/** key: "文字" の値を読む */
function pickText(code, key) {
  const m = new RegExp(`\\b${key}\\s*:\\s*(["'\`])((?:\\\\.|(?!\\1).)*)\\1`).exec(code);
  // \" や \\、\n のような書き方は、もとの文字に戻す（ほかはそのまま）
  return m ? m[2].replace(/\\(["'`\\n])/g, (_, c) => (c === "n" ? "\n" : c)) : "";
}

/** game.js から作品の情報（作品ID・使う操作・制限時間と、meta の中身）を読み取る（実行はしない） */
export function readMeta(code) {
  code = stripNotes(code);
  const meta = META_RE.exec(code)?.[2] ?? "";
  // meta の外は、最初の setup( などの関数の前までを見る。ゲームの中の値を、作品の情報とまちがえないように
  const top = hideMeta(code).split(/\b(?:setup|update|onTimeUp)\s*[(:]/)[0];
  const limit = /\btimeLimit\s*:\s*(\d+(?:\.\d+)?)/.exec(top);
  const ver = /\bver\s*:\s*(\d+)/.exec(meta);
  return {
    id: pickText(top, "gameId"),
    controls: pickText(top, "controls"),
    timeLimit: limit ? Number(limit[1]) : null,
    ver: ver ? Number(ver[1]) : null,
    author: pickText(meta, "author"),
    title: pickText(meta, "title"),
    slug: pickText(meta, "slug"),
    howToPlay: pickText(meta, "howToPlay"),
  };
}

/** meta を外したコード（AI に送るとき・中身が同じか比べるとき） */
export function hideMeta(code) {
  return String(code ?? "").replace(META_RE, "$1");
}

/**
 * AI に場所を伝えるための、line 行目（1から）とその前後の行。line 行目には → を付ける。
 * 行番号は meta の分だけ AI の持っているコードとずれるので、番号ではなくコードそのもので伝える。
 * 空の行と meta は入れない。line 行目がなければ ""
 */
export function linesAround(code, line) {
  const lines = String(code ?? "")
    .replace(META_RE, (_, before, meta) => before + meta.replace(/[^\n]/g, ""))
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

// ---------------- 作品ID と安全な名前（制作ページが管理する） ----------------

/**
 * 作品ID: 英小文字1文字 + 英小文字・数字7文字で、数字を1つ以上ふくむ（例 k7q2xm4p）。
 * 数字を入れるのは、AI が自分で考えた読める名前（例 shooting）を作品ID と取り違えないため
 */
export const GAME_ID_RE = /^[a-z](?=[a-z0-9]*\d)[a-z0-9]{7}$/;

/** 新しい作品ID を作る（数字だけにならないよう、最初は英小文字） */
export function newGameId(random = defaultRandom) {
  // 見まちがえやすい l・o・0・1 は使わない（部員がシートや PR で読むため）
  const letters = "abcdefghijkmnpqrstuvwxyz";
  const chars = letters + "23456789";
  for (;;) {
    let id = letters[Math.floor(random() * letters.length)];
    for (let i = 0; i < 7; i++) id += chars[Math.floor(random() * chars.length)];
    if (GAME_ID_RE.test(id)) return id;
  }
}

function defaultRandom() {
  const a = new Uint32Array(1);
  globalThis.crypto.getRandomValues(a);
  return a[0] / 2 ** 32;
}

/** 安全な名前: 英小文字と - だけ、2〜21 文字。フォルダ名は <作品ID>-<安全な名前>（全体で 30 文字以内） */
export const SLUG_RE = /^[a-z](?:[a-z]|-(?=[a-z])){1,20}$/;

/** AI や人が書いた名前を、安全な名前の形に直す。直せないときは "game" */
export function sanitizeSlug(text) {
  const s = String(text ?? "")
    .toLowerCase()
    .replace(/[^a-z]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, 21)
    .replace(/-+$/, "");
  return SLUG_RE.test(s) ? s : "game";
}

/** 作品のフォルダ名 <作品ID>-<安全な名前> */
export function workFolderName(id, slug) {
  return `${id}-${sanitizeSlug(slug)}`;
}

// ---------------- サムネイル（遊んでいる場面の画像） ----------------

/** 作品のフォルダに入れるサムネイルのファイル名と、大きさ（エンジンの scene.ts と同じ） */
export const COVER_FILE = "cover.jpg";
export const COVER_WIDTH = 640;
export const COVER_HEIGHT = 360;

/**
 * サムネイルに使えるファイルか確かめる（JPEG の印・縦横・容量）。使えなければわけを返す
 * @param {Uint8Array} bytes
 * @returns {string} 使えるなら ""
 */
export function coverProblem(bytes) {
  if (bytes.length > LIMITS.cover)
    return `大きすぎます（${formatSize(bytes.length)}、上限 ${formatSize(LIMITS.cover)}）`;
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return "JPEG ではありません";
  // 区切り（FF xx 長さ）を順にたどって、縦横が書いてあるところ（SOF）を探す
  for (let at = 2; at + 9 < bytes.length && bytes[at] === 0xff;) {
    const mark = bytes[at + 1];
    if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) {
      const height = bytes[at + 5] * 256 + bytes[at + 6];
      const width = bytes[at + 7] * 256 + bytes[at + 8];
      return width === COVER_WIDTH && height === COVER_HEIGHT
        ? ""
        : `大きさが ${COVER_WIDTH}×${COVER_HEIGHT} ではありません`;
    }
    at += 2 + bytes[at + 2] * 256 + bytes[at + 3];
  }
  return "JPEG として読めません";
}

/** サムネイルの data URL を中身（バイト列）にする。サムネイルに使えなければ null */
export function coverBytes(url) {
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(url ?? ""));
  if (!m || m[1].length > LIMITS.cover * 1.4) return null;
  try {
    const bytes = Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0));
    return coverProblem(bytes) ? null : bytes;
  } catch {
    return null;
  }
}

// ---------------- タイトル画面の名前・説明 ----------------

const SETUP_KEYS = ["title", "slug", "howToPlay"];

/** AI が書いた #GG-SETUP（名前・説明）を読み取る。目印がなければ null。書いていない項目は入れない */
export function parseSetup(text) {
  const m = /#GG-SETUP[^\n]*\n([\s\S]*?)(?:\*\/|```|$)/.exec(String(text ?? ""));
  if (!m) return null;
  const out = {};
  for (const raw of m[1].split("\n")) {
    const kv = /^[\s*・-]*([A-Za-z]+)\s*[:：]\s*(.*)$/.exec(raw);
    if (!kv || !SETUP_KEYS.includes(kv[1])) continue;
    const value = kv[2]
      .trim()
      .replace(/^(["'「])(.*)(["'」]),?$/, "$2")
      .trim();
    if (!value) continue;
    out[kv[1]] = value;
  }
  return out;
}

/** コードから #GG-SETUP のコメントを外す（中身は作品の情報に入れるので、もう要らない） */
export function dropSetup(code) {
  return String(code ?? "").replace(/\/\*\s*#GG-SETUP[\s\S]*?\*\/[ \t]*\n?/g, "");
}

/**
 * 作品の情報を書き換える（なければ足す）。gameId は GG.defineGame のすぐ中、ほかは meta に入る。
 * 値に undefined を渡した項目はさわらない。メモ（#GG-NOTES）の中は書き換えない。
 */
export function setMetaFields(code, { gameId, ...fields }) {
  code = String(code ?? "");
  const notes = NOTES_RE.exec(code);
  const head = notes ? code.slice(0, notes.index + notes[0].length) : "";
  const now = readMeta(code);
  let rest = hideMeta(code.slice(head.length));

  const id = gameId ?? now.id;
  const idRe = /(GG\s*\.\s*defineGame\s*\(\s*\{[^{}]*?\bgameId\s*:\s*)(["'`])[^"'`]*\2/;
  if (idRe.test(rest)) rest = rest.replace(idRe, (_m, pre) => pre + JSON.stringify(id));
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

const dropComments = (text) => text.replace(/\/\/[^\n]*/g, "");

/** コードを、メモなど・作品の情報（最初の setup( などの関数の前まで）・残り に分ける。meta は先に外しておく */
function splitTop(body) {
  const notes = NOTES_RE.exec(body);
  const from = notes ? notes.index + notes[0].length : 0;
  const start = /GG\s*\.\s*defineGame\s*\(\s*\{/.exec(body.slice(from));
  if (!start) return [body, "", ""];
  const begin = from + start.index + start[0].length;
  const fn = body.slice(begin).search(/\b(?:setup|update|onTimeUp)\s*[(:]/);
  const end = fn < 0 ? body.length : begin + fn;
  return [body.slice(0, begin), body.slice(begin, end), body.slice(end)];
}

/** 代わりを選んでいない画像の色（エンジンの scene.ts と同じ） */
const DEFAULT_COLOR = { icon: "#000000", bg: "#ffffff" };

/** オリジナル素材の代わりの初期値。画像には必ず色が入り、音は null（無音） */
export function defaultStandIn(id) {
  return DEFAULT_COLOR[id.slice(0, id.indexOf("-"))] ?? null;
}

/** standIns に書いてあるとおりの [ID, 値]（空なら null） */
function writtenStandIns(code) {
  const top = splitTop(hideMeta(code))[1];
  const inner = dropComments(STAND_INS_RE.exec(top)?.[1] ?? "");
  const pairs = inner.matchAll(
    /["'`]([\w-]+)["'`]\s*:\s*(?:["'`]([^"'`\n]*)["'`]|null|undefined)/g,
  );
  return [...pairs].map((m) => [m[1], m[2]?.trim() || null]);
}

/** 代わりを null と書いてある画像の ID（null を使えるのは音だけ） */
export function nullImagesIn(code) {
  return writtenStandIns(code)
    .filter(([id, to]) => to === null && defaultStandIn(id) !== null)
    .map(([id]) => id);
}

/**
 * コードに書いてある、この作品の素材を読む。
 *   imports: 取り込んだライブラリの素材 ID
 *   standIns: { 取り込んだオリジナル素材の ID: ファイルがないときに代わりに使うもの（素材ID・色・絵文字。無音なら null） }。
 *     画像に null と書いてあれば、初期値の色として読む
 */
export function readAssets(code) {
  const top = splitTop(hideMeta(code))[1];
  const ids = dropComments(IMPORTS_RE.exec(top)?.[1] ?? "").matchAll(/["'`]([\w-]+)["'`]/g);
  return {
    imports: [...new Set([...ids].map((m) => m[1]))],
    standIns: Object.fromEntries(
      writtenStandIns(code).map(([id, to]) => [id, to ?? defaultStandIn(id)]),
    ),
  };
}

/** 取り込みの一覧（imports）だけを外したコード。使っていない素材まで、作品のファイルに入れないために使う */
export function hideImports(code) {
  const [head, top, rest] = splitTop(String(code ?? ""));
  return head + top.replace(IMPORTS_RE, "") + rest;
}

/** この作品の素材（imports と standIns）を外したコード。ほかの場所で使っている素材を調べるときに使う */
export function hideAssets(code) {
  code = String(code ?? "");
  const meta = META_RE.test(code) ? readMeta(code) : null;
  const [head, top, rest] = splitTop(hideMeta(code));
  const body = head + top.replace(IMPORTS_RE, "").replace(STAND_INS_RE, "") + rest;
  return meta ? setMetaFields(body, metaOnly(meta)) : body;
}

function metaOnly(meta) {
  return Object.fromEntries(META_KEYS.map((key) => [key, meta[key]]));
}

/** コードに書く形（AI に見せるときも同じ形にする） */
export function assetFieldsText({ imports, standIns }) {
  const block = (lines) => (lines.length ? `\n${lines.map((l) => `    ${l},\n`).join("")}  ` : "");
  const ids = imports.map((id) => JSON.stringify(id));
  const pairs = Object.entries(standIns).map(
    ([id, to]) => `${JSON.stringify(id)}: ${JSON.stringify(to)}`,
  );
  return `  imports: [${block(ids)}],\n  standIns: {${block(pairs)}},\n`;
}

/** この作品の素材を書き換える（なければ gameId の下に足す） */
export function setAssets(code, assets) {
  code = String(code ?? "");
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
function insertLine(code, after, text) {
  const start = "GG\\s*\\.\\s*defineGame\\s*\\(\\s*\\{";
  const line = new RegExp(`${start}[^{}]*?\\b${after}\\s*,[ \\t]*(?://[^\\n]*)?\\n`);
  if (line.test(code)) return code.replace(line, (m) => m + text);
  return code.replace(new RegExp(`${start}[ \\t]*\\n?`), (m) => `${m.trimEnd()}\n${text}`);
}

/**
 * 提出用ZIPの中身を確かめる
 * @param {{ name: string, data: Uint8Array }[]} files
 */
export function checkPackage(files) {
  const errors = [];
  const warnings = [];
  let code = null;
  let cover = null;
  const assets = [];
  let total = 0;
  const seen = new Set();

  // ZIPを作り直したときにできがちな「フォルダ名/」を外す
  const prefix = commonFolder(files.map((f) => f.name));

  for (const file of files) {
    const name = file.name.slice(prefix.length);
    if (name.startsWith("__MACOSX/") || /(^|\/)\.DS_Store$|(^|\/)Thumbs\.db$/.test(name)) {
      continue;
    }
    total += file.data.length;
    if (name === "game.js") {
      code = new TextDecoder().decode(file.data);
      if (file.data.length > LIMITS.code) {
        errors.push(
          `game.js が大きすぎます（${formatSize(file.data.length)}、上限 ${formatSize(LIMITS.code)}）`,
        );
      }
      continue;
    }
    if (name === "gg.json") continue;
    if (name === COVER_FILE) {
      // 使えないサムネイルは、ないのと同じにする
      const problem = coverProblem(file.data);
      if (problem)
        warnings.push(`サムネイル（${COVER_FILE}）は使えないので無視しました: ${problem}`);
      else cover = file.data;
      continue;
    }
    const m = /^assets\/([^/]+)$/.exec(name);
    if (!m) {
      warnings.push(`使わないファイルなので無視しました: ${name}`);
      total -= file.data.length;
      continue;
    }
    const ext = extOf(m[1]);
    const type = ASSET_TYPES[ext];
    const assetName = m[1].slice(0, m[1].length - ext.length - 1);
    if (!type) {
      errors.push(`この種類のファイルは使えません: ${name}`);
      continue;
    }
    if (!ASSET_NAME_RE.test(assetName)) {
      errors.push(`素材の名前は半角の小文字・数字・_ - だけにしてください: ${name}`);
      continue;
    }
    if (seen.has(assetName)) {
      errors.push(`同じ名前の素材が2つあります: ${assetName}`);
      continue;
    }
    seen.add(assetName);
    const limit = type.kind === "image" ? LIMITS.image : LIMITS.sound;
    if (file.data.length > limit) {
      errors.push(
        `${name} が大きすぎます（${formatSize(file.data.length)}、上限 ${formatSize(limit)}）`,
      );
    }
    assets.push({ name: assetName, ext, kind: type.kind, data: file.data });
  }

  if (code === null) errors.push("game.js が入っていません");
  else if (!/GG\s*\.\s*defineGame\s*\(/.test(code)) {
    errors.push("game.js に GG.defineGame( がありません");
  } else {
    const { controls } = readMeta(code);
    if (!controls) {
      warnings.push("controls（使う操作）が書いてないので、全部の操作を使う作品として扱います");
    } else if (!Object.hasOwn(CONTROLS, controls)) {
      errors.push(
        `controls（使う操作）の「${controls}」は使えません。${Object.keys(CONTROLS).join(" / ")} のどれかにしてください`,
      );
    }
  }
  if (assets.length > LIMITS.assetCount) {
    errors.push(`素材が多すぎます（${assets.length}個、上限 ${LIMITS.assetCount}個）`);
  }
  if (total > LIMITS.total) {
    errors.push(`全体が大きすぎます（${formatSize(total)}、上限 ${formatSize(LIMITS.total)}）`);
  }
  return { errors, warnings, code, cover, assets, prefix };
}

function commonFolder(names) {
  const real = names.filter((n) => !n.startsWith("__MACOSX/"));
  if (real.length === 0 || real.includes("game.js")) return "";
  const first = real[0].split("/")[0] + "/";
  return real.every((n) => n.startsWith(first)) ? first : "";
}

/**
 * AI が「できない」と答えたとき（#GG-REQUEST で始まるブロック）を読み取る
 * @returns {{ student: string, developer: string, summary: string, raw: string } | null}
 */
export function parseRequest(text) {
  const start = String(text).indexOf("#GG-REQUEST");
  if (start < 0) return null;
  let raw = text.slice(start);
  const fence = raw.indexOf("```");
  if (fence >= 0) raw = raw.slice(0, fence);
  raw = raw.trim();
  const body = raw.replace(/^#GG-REQUEST\s*/, "");
  const devAt = body.indexOf("【開発者向け】");
  const studentPart = devAt >= 0 ? body.slice(0, devAt) : body;
  const student = studentPart.replace(/^【生徒向け】\s*/, "").trim();
  const developer = devAt >= 0 ? body.slice(devAt + "【開発者向け】".length).trim() : "";
  const m = /できないこと[:：]\s*(.+)/.exec(student);
  const summary = (m ? m[1] : student.split("\n")[0] || "").trim().slice(0, 60);
  return { student, developer, summary, raw };
}

// ---------------- AI のメモ（#GG-NOTES） ----------------

const NOTES_RE = /\/\*\s*#GG-NOTES([\s\S]*?)\*\//;

/** メモの部分を取り除く（タイトルなどを読むときに、メモの中の文字を拾わないように） */
export function stripNotes(code) {
  return String(code ?? "").replace(NOTES_RE, "");
}

const NONE_RE = /^(なし|特になし|ない|無し|-|ー|none)[。.]?$/i;

/**
 * game.js の先頭にある AI のメモを読み取る。
 *
 * /* #GG-NOTES
 * メッセージ:
 * - 敵の速さは決まっていなかったので、だんだん速くなるようにしました
 * 変更点:
 * - 敵の弾を小さくした
 * バグ修正:
 * - 敵に当たっても体力が減らなかったのを直した
 * 改善案:
 * - 妥協した点: … / ほしい機能: …
 * *\/
 *
 * どの版をもとにしたかは AI に書かせず、制作ページが覚えている元の版を prev で渡す。
 * bugfixOf は「バグを直した元の版」（＝ prev。バグ修正がなければ null）
 * @param {string} code
 * @param {number | null} [prev] 元にした版の ver
 * @returns {{ prev: number | null, changes: string[], bugfixes: string[], bugfix: string, bugfixOf: number | null, ideas: string[], messages: string[] } | null}
 */
export function parseNotes(code, prev = null) {
  const m = NOTES_RE.exec(String(code ?? ""));
  if (!m) return null;
  const sections = { メッセージ: [], 変更点: [], バグ修正: [], 改善案: [] };
  let current = null;
  for (const rawLine of m[1].split("\n")) {
    const line = rawLine.replace(/^\s*\*?\s?/, "").trimEnd();
    const head = /^(メッセージ|変更点|バグ修正|改善案)\s*[:：]\s*(.*)$/.exec(line.trim());
    if (head) {
      current = sections[head[1]];
      if (head[2].trim()) current.push(head[2].trim());
      continue;
    }
    if (!current || !line.trim()) continue;
    const item = /^\s*[-・*]\s*(.*)$/.exec(line);
    if (item) current.push(item[1].trim());
    else if (current.length) current[current.length - 1] += "\n" + line.trim();
    else current.push(line.trim());
  }
  const clean = (list) => list.filter((t) => t && !NONE_RE.test(t.trim()));
  const bugfixes = clean(sections.バグ修正);
  return {
    prev,
    changes: clean(sections.変更点),
    bugfixes,
    bugfix: bugfixes.join("、"),
    bugfixOf: bugfixes.length ? prev : null,
    ideas: clean(sections.改善案),
    // AI から作っている人へ（自分で決めたこと・確かめてほしいことなど）。メッセージ欄にログとして出す
    messages: clean(sections.メッセージ),
  };
}
