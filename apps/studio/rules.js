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
export const STUDENT_ID_RE = /^[A-Za-z0-9]{4,20}$/;
export const GAME_ID_RE = /^[a-z0-9][a-z0-9-]{1,29}$/;

// 大きさの上限（仮の値。文化祭PCでの読み込み時間を見て調整する）
export const LIMITS = {
  code: 200 * 1024,
  image: 2 * 1024 * 1024,
  sound: 5 * 1024 * 1024,
  total: 15 * 1024 * 1024,
  assetCount: 40,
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

/** ファイル名から、素材の名前の候補を作る（使えない文字は消す） */
export function suggestAssetName(fileName) {
  const base = fileName.replace(/\.[^.]*$/, "").toLowerCase();
  const cleaned = base
    .replace(/[\s.]+/g, "_")
    .replace(/[^a-z0-9_-]/g, "")
    .replace(/^[_-]+/, "")
    .slice(0, 32);
  return cleaned;
}

/** game.js から title・author・id・ver を読み取る（実行はしない） */
export function readMeta(code) {
  code = stripNotes(String(code ?? ""));
  const pick = (key) => {
    const m = new RegExp(`\\b${key}\\s*:\\s*(["'\`])((?:\\\\.|(?!\\1).)*)\\1`).exec(code);
    return m ? m[2] : "";
  };
  const ver = /\bver\s*:\s*(\d+)/.exec(code);
  return {
    title: pick("title"),
    author: pick("author"),
    id: pick("id"),
    ver: ver ? Number(ver[1]) : null,
  };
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
 * 前回のバージョン: 2
 * 変更点:
 * - 敵の弾を小さくした
 * バグ修正:
 * - 敵に当たっても体力が減らなかったのを直した
 * 改善案:
 * - 妥協した点: … / ほしい機能: …
 * *\/
 *
 * bugfixOf は「バグを直した元の版」（＝前回のバージョン。バグ修正がなければ null）
 * @returns {{ prev: number | null, changes: string[], bugfixes: string[], bugfix: string, bugfixOf: number | null, ideas: string[] } | null}
 */
export function parseNotes(code) {
  const m = NOTES_RE.exec(String(code ?? ""));
  if (!m) return null;
  const sections = { 前回のバージョン: [], 変更点: [], バグ修正: [], 改善案: [] };
  let current = null;
  for (const rawLine of m[1].split("\n")) {
    const line = rawLine.replace(/^\s*\*?\s?/, "").trimEnd();
    const head = /^(前回のバージョン|変更点|バグ修正|改善案)\s*[:：]\s*(.*)$/.exec(line.trim());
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
  const prevMatch = /(\d+)/.exec(sections.前回のバージョン.join(" "));
  const prev = prevMatch ? Number(prevMatch[1]) : null;
  const bugfixes = clean(sections.バグ修正);
  // 古い書き方「バグ修正: ver 2（…）」にも対応する
  const oldStyle = /^ver\s*[:：]?\s*(\d+)\s*/i.exec(bugfixes[0] ?? "");
  if (oldStyle) {
    bugfixes[0] = bugfixes[0].slice(oldStyle[0].length).replace(/^[（(](.*)[）)]$/s, "$1");
    if (!bugfixes[0]) bugfixes.shift();
  }
  const fixedFrom = oldStyle ? Number(oldStyle[1]) : prev;
  return {
    prev,
    changes: clean(sections.変更点),
    bugfixes,
    bugfix: bugfixes.join("、"),
    bugfixOf: bugfixes.length || oldStyle ? fixedFrom : null,
    ideas: clean(sections.改善案),
  };
}
