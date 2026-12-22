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

/** 今の操作に kind を足せる、いちばん少ないテンプレート */
export function controlsWith(controls, kind) {
  const need = [...controlKinds(controls), kind];
  return Object.keys(CONTROLS)
    .filter((name) => need.every((k) => CONTROLS[name].includes(k)))
    .sort((a, b) => CONTROLS[a].length - CONTROLS[b].length)[0];
}

/** game.js から作品の情報（タイトル・作者・作品ID・説明・色など）を読み取る（実行はしない） */
export function readMeta(code) {
  code = metaPart(stripNotes(String(code ?? ""))).meta;
  const pick = (key) => {
    const m = new RegExp(`\\b${key}\\s*:\\s*(["'\`])((?:\\\\.|(?!\\1).)*)\\1`).exec(code);
    // \" や \\、\n のような書き方は、もとの文字に戻す（ほかはそのまま）
    return m ? m[2].replace(/\\(["'`\\n])/g, (_, c) => (c === "n" ? "\n" : c)) : "";
  };
  const ver = /\bver\s*:\s*(\d+)/.exec(code);
  return {
    title: pick("title"),
    author: pick("author"),
    id: pick("gameId"),
    slug: pick("slug"),
    controls: pick("controls"),
    howToPlay: pick("howToPlay"),
    colorTop: pick("colorTop"),
    colorBottom: pick("colorBottom"),
    ver: ver ? Number(ver[1]) : null,
  };
}

/**
 * title・id などを書く部分（GG.defineGame({ から、最初の setup( などの関数の前まで）と、その後ろに分ける。
 * ゲームの中の { title: "…" } のような値を、作品の情報とまちがえないように
 */
function metaPart(code) {
  const start = code.search(/GG\s*\.\s*defineGame\s*\(/);
  const from = start < 0 ? 0 : start;
  const fn = /\b(setup|update|onTimeUp)\s*(\(|:)/.exec(code.slice(from));
  const end = fn ? from + fn.index : code.length;
  return { meta: code.slice(0, end), body: code.slice(end) };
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

/** GG.defineGame の作品の情報の並び。足すときの位置に使う */
const META_ORDER = [
  "api",
  "gameId",
  "ver",
  "author",
  "title",
  "slug",
  "howToPlay",
  "colorTop",
  "colorBottom",
];

/** 制作ページが管理し、AI には見せない項目（gameId は、別の作品のコードを貼ったときに気づけるよう見せる） */
const HIDDEN_FIELDS = ["ver", "author", "title", "slug", "howToPlay", "colorTop", "colorBottom"];

/** AI に見せない項目の行を外す（関数より前の、作品の情報を書く部分だけを見る） */
export function hideFields(code) {
  code = String(code ?? "");
  const start = code.search(/GG\s*\.\s*defineGame\s*\(/);
  if (start < 0) return code;
  const { meta, body } = metaPart(code.slice(start));
  let rest = meta;
  for (const key of HIDDEN_FIELDS) {
    const value = `(?:\\d+|(["'\`])(?:\\\\.|(?!\\1).)*\\1)`;
    const line = new RegExp(
      `^[ \\t]*${key}\\s*:\\s*${value}[ \\t]*,?[ \\t]*(?://[^\\n]*)?\\n`,
      "m",
    );
    // 1行に続けて書いてあるとき
    const inline = new RegExp(`(?<=[{,]\\s*)${key}\\s*:\\s*${value}\\s*,[ \\t]*`);
    rest = line.test(rest) ? rest.replace(line, "") : rest.replace(inline, "");
  }
  return code.slice(0, start) + rest + body;
}

// ---------------- サムネイル（タイトル画面の名前・説明・色） ----------------

/** 色がない作品のタイトル画面（上・下）。エンジンの color.ts と同じ */
export const TITLE_COLORS = ["#24476b", "#0d1626"];
const COLOR_RE = /^#[0-9a-f]{6}$/i;

/** タイトル画面の2色（上・下）。どちらかでも正しくなければ、決まった2色 */
export function titleColors(top, bottom) {
  return COLOR_RE.test(top) && COLOR_RE.test(bottom) ? [top, bottom] : [...TITLE_COLORS];
}

const SETUP_KEYS = ["title", "slug", "howToPlay", "colorTop", "colorBottom"];

/**
 * AI が書いた #GG-SETUP（名前・説明・色）を読み取る。目印がなければ null。
 * 書いていない項目と、正しくない色は入れない
 */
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
    if (!value || (kv[1].startsWith("color") && !COLOR_RE.test(value))) continue;
    out[kv[1]] = value;
  }
  return out;
}

/** コードから #GG-SETUP のコメントを外す（中身は作品の情報に入れるので、もう要らない） */
export function dropSetup(code) {
  return String(code ?? "").replace(/\/\*\s*#GG-SETUP[\s\S]*?\*\/[ \t]*\n?/g, "");
}

/**
 * GG.defineGame の中の作品の情報を書き換える（なければ足す）。
 * 値に undefined を渡した項目はさわらない。メモ（#GG-NOTES）の中は書き換えない。
 */
export function setMetaFields(code, fields) {
  code = String(code ?? "");
  const notes = NOTES_RE.exec(code);
  const head =
    notes && notes.index === code.search(/\S/) ? code.slice(0, notes.index + notes[0].length) : "";
  const parts = metaPart(code.slice(head.length));
  let rest = parts.meta;
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined || value === null) continue;
    const literal = key === "ver" ? String(value) : JSON.stringify(String(value));
    const re =
      key === "ver"
        ? /(\bver\s*:\s*)\d+/
        : new RegExp(`(\\b${key}\\s*:\\s*)(["'\`])(?:\\\\.|(?!\\2).)*\\2`);
    if (re.test(rest)) {
      rest = rest.replace(re, (_m, pre) => pre + literal);
      continue;
    }
    // ない項目は、説明書の並び（api・gameId・ver・author → title・slug）で前に来る行の下に足す。
    // 前の行が1つもなければ GG.defineGame({ の直後
    const metaLine = (k) =>
      ["ver", "api"].includes(k)
        ? new RegExp(`\\b${k}\\s*:\\s*\\d+\\s*,[^\\n]*\\n`).exec(rest)
        : new RegExp(`\\b${k}\\s*:\\s*(["'\`])(?:\\\\.|(?!\\1).)*\\1\\s*,[^\\n]*\\n`).exec(rest);
    const before = META_ORDER.slice(0, META_ORDER.indexOf(key)).reverse();
    const anchor =
      before.map(metaLine).find(Boolean) ?? /GG\s*\.\s*defineGame\s*\(\s*\{[^\n]*\n/.exec(rest);
    if (!anchor) {
      // 1行に続けて書いてあるときは、{ のすぐ後ろに足す
      rest = rest.replace(/GG\s*\.\s*defineGame\s*\(\s*\{/, (s) => `${s} ${key}: ${literal},`);
      continue;
    }
    const at = anchor.index + anchor[0].length;
    const indent = /^[ \t]*/.exec(rest.slice(at))[0] || "  ";
    const line = `${indent}${key}: ${literal},\n`;
    rest = rest.slice(0, at) + line + rest.slice(at);
  }
  return head + rest + parts.body;
}

/**
 * 提出用ZIPの中身を確かめる
 * @param {{ name: string, data: Uint8Array }[]} files
 */
export function checkPackage(files) {
  const errors = [];
  const warnings = [];
  let code = null;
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
  return { errors, warnings, code, assets, prefix };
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
