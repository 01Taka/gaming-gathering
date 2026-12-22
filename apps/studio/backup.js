// 全作品のバックアップ（1つの ZIP）の中身と、読み込むときの合流のしかた。画面や保存にはよらない計算だけを置く。
//   gg-backup.json … 目印と保存した日時
//   works.json     … 作品（今のコード、割り当て、依頼文の入力、「できない」の記録、作品の鍵、提出の状態）
//   history.json   … これまでのバージョン。似たコードが続くので、1つのファイルにまとめるとよく縮む
//   own.json       … オリジナル素材の名前・ジャンル・フォルダ。ファイルは assets/<id>.<拡張子>
import { GENRES } from "./library.js";
import { newOwnId } from "./own-assets.js";
import { ASSET_NAME_RE, ASSET_TYPES } from "./rules.js";
import { newProjectKey } from "./store.js";

export const BACKUP_MARK = "gg-backup.json";
/** 展開したあとの大きさの上限（壊れたファイルや、わざと大きくしたファイルでブラウザを止めないため） */
export const BACKUP_MAX_BYTES = 2000 * 1024 * 1024;

function base64ToBytes(dataUrl) {
  const bin = atob(dataUrl.slice(dataUrl.indexOf(",") + 1));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToBase64(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

/**
 * ZIP に入れるファイル。学籍番号などの設定は入れない
 * @param {{ projects: object[], history: object[], own: object[] }} data
 */
export function backupFiles({ projects, history, own }, savedAt = Date.now()) {
  const json = (name, value) => ({ name, data: JSON.stringify(value) });
  const byWork = [...history].sort(
    (a, b) => a.gameId.localeCompare(b.gameId) || a.savedAt - b.savedAt,
  );
  return [
    json(BACKUP_MARK, { format: 1, savedAt }),
    json("works.json", projects),
    json(
      "history.json",
      byWork.map(({ seq: _seq, ...h }) => h),
    ),
    json(
      "own.json",
      own.map(({ dataUrl: _dataUrl, ...a }) => a),
    ),
    ...own.map((a) => ({ name: `assets/${a.id}.${a.ext}`, data: base64ToBytes(a.dataUrl) })),
  ];
}

/** ZIP の中身から、作品・バージョン・素材を取り出す。形のおかしいものは飛ばす */
export function readBackup(files) {
  const byName = new Map(files.map((f) => [f.name, f.data]));
  const json = (name) => {
    if (!byName.has(name)) throw new Error(`${name} が入っていません`);
    return JSON.parse(new TextDecoder().decode(byName.get(name)));
  };
  const list = (name) => {
    const value = json(name);
    if (!Array.isArray(value)) throw new Error(`${name} の形が正しくありません`);
    return value.filter((v) => v && typeof v === "object");
  };
  const mark = json(BACKUP_MARK);
  if (mark.format !== 1) {
    throw new Error(
      "新しい形のバックアップです。制作ページを再読み込みしてから、もう一度試してください",
    );
  }
  const isMap = (v) => v && typeof v === "object" && !Array.isArray(v);
  const own = [];
  for (const a of list("own.json")) {
    const type = ASSET_TYPES[a.ext];
    const data = byName.get(`assets/${a.id}.${a.ext}`);
    if (!type || !data || !ASSET_NAME_RE.test(a.id) || GENRES[a.genre]?.kind !== type.kind)
      continue;
    own.push({
      id: a.id,
      label: String(a.label ?? a.id),
      ext: a.ext,
      size: data.length,
      dataUrl: `data:${type.mime};base64,${bytesToBase64(data)}`,
      genre: a.genre,
      folder: String(a.folder ?? ""),
      addedAt: Number(a.addedAt) || 0,
    });
  }
  const projects = list("works.json")
    .filter((p) => typeof p.key === "string" && p.key && typeof p.code === "string")
    .map((p) => ({
      ...p,
      own: isMap(p.own) ? p.own : {},
      library: Array.isArray(p.library) ? p.library : [],
      requests: Array.isArray(p.requests) ? p.requests : [],
      prompts: isMap(p.prompts) ? p.prompts : {},
    }));
  const history = list("history.json").filter(
    (h) => typeof h.gameId === "string" && typeof h.code === "string" && Number(h.savedAt) > 0,
  );
  return { projects, history, own };
}

const newest = (list) => list.reduce((m, h) => Math.max(m, h.savedAt), 0);

/** a の最後のバージョンまで、b も持っているか（b が a と同じか、その先に進んでいるか） */
function includesLatest(a, b) {
  const last = newest(a.history);
  return last ? b.history.some((h) => h.savedAt === last) : a.project.code === b.project.code;
}

/** 鍵がないほうが残るときは、もう片方の鍵を引き継ぐ（出し直せなくならないように） */
function keepKey(winner, loser) {
  if (winner.submitKey || !loser.submitKey) return winner;
  return { ...winner, submitKey: loser.submitKey, submittedAs: loser.submittedAs };
}

/**
 * バックアップを今のデータに合流させる計画を立てる。今あるものは何も消さない。
 *   ・ない作品は足す
 *   ・同じ作品は、先に進んでいるほうを残す（同じところなら、あとで保存したほう）
 *   ・両方が別々に進んでいたら、バックアップのほうを別の作品として足す
 * @param {{ projects: object[], history: object[], own: object[] }} local
 * @param {{ projects: object[], history: object[], own: object[] }} incoming
 * @returns {{ projects: object[], history: object[], own: object[],
 *   counts: { added: number, updated: number, kept: number, both: number, own: number } }} 書き込むもの
 */
export function planRestore(local, incoming, { makeKey = newProjectKey, makeId = newOwnId } = {}) {
  const counts = { added: 0, updated: 0, kept: 0, both: 0, own: 0 };
  const out = { projects: [], history: [], own: [], counts };

  // 素材: 同じ id か、同じファイルがあればそれを使う。id が同じで中身が違えば、別の素材として足す
  const same = (a, b) => a.genre === b.genre && a.dataUrl === b.dataUrl;
  const localOwn = new Map(local.own.map((a) => [a.id, a]));
  const incomingIds = new Set(incoming.own.map((a) => a.id));
  const taken = new Set();
  const newIdOf = new Map();
  for (const a of incoming.own) {
    const mine = localOwn.get(a.id);
    if (mine && same(mine, a)) {
      newIdOf.set(a.id, a.id);
      continue;
    }
    // 1つの素材に2つをまとめない（1つの作品の2か所で使っていることがあるため）
    const twin = local.own.find((o) => same(o, a) && !incomingIds.has(o.id) && !taken.has(o.id));
    if (twin) {
      taken.add(twin.id);
      newIdOf.set(a.id, twin.id);
      continue;
    }
    const id = mine ? makeId() : a.id;
    newIdOf.set(a.id, id);
    out.own.push({ ...a, id });
    counts.own++;
  }
  const withOwn = (p) => ({
    ...p,
    own: Object.fromEntries(
      Object.entries(p.own ?? {})
        .filter(([, id]) => newIdOf.has(id))
        .map(([slot, id]) => [slot, newIdOf.get(id)]),
    ),
  });

  const historyOf = (data, key) => data.history.filter((h) => h.gameId === key);
  for (const p of incoming.projects) {
    const theirs = { project: p, history: historyOf(incoming, p.key) };
    const mine = local.projects.find((o) => o.key === p.key);
    if (!mine) {
      out.projects.push(withOwn(p));
      out.history.push(...theirs.history);
      counts.added++;
      continue;
    }
    const ours = { project: mine, history: historyOf(local, p.key) };
    const localHasTheirs = includesLatest(theirs, ours);
    const theyHaveLocal = includesLatest(ours, theirs);
    if (!localHasTheirs && !theyHaveLocal) {
      const copy = local.projects.find((o) => o.copyOf === copyMark(theirs));
      if (copy) {
        counts.kept++; // 同じバックアップを前にも読み込んでいる
        continue;
      }
      const key = makeKey();
      out.projects.push({ ...withOwn(p), key, copyOf: copyMark(theirs) });
      out.history.push(...theirs.history.map((h) => ({ ...h, gameId: key })));
      counts.both++;
      continue;
    }
    const takeTheirs =
      localHasTheirs && theyHaveLocal ? (p.updatedAt ?? 0) > (mine.updatedAt ?? 0) : theyHaveLocal;
    const winner = takeTheirs ? keepKey(withOwn(p), mine) : keepKey(mine, p);
    if (winner !== mine) out.projects.push(winner);
    const have = new Set(ours.history.map((h) => h.savedAt));
    out.history.push(...theirs.history.filter((h) => !have.has(h.savedAt)));
    counts[takeTheirs ? "updated" : "kept"]++;
  }
  return out;
}

/** どのバックアップの、どこまで進んだ作品の写しか */
function copyMark({ project, history }) {
  return `${project.key}:${newest(history)}`;
}

// ---------------- お知らせ ----------------

const DAY = 24 * 60 * 60 * 1000;
/** あとで、を押したあと、次に知らせるまで */
export const REMIND_LATER_MS = 3 * DAY;

/**
 * バックアップをすすめるか。まだ保存していないバージョンが10個たまったか、1つでもあって7日たったとき
 * @param {{ savedAt: number }[]} history 全作品のバージョン
 * @returns {number} まだ保存していないバージョンの数（すすめないときは 0）
 */
export function backupDue(history, { lastAt = 0, laterAt = 0, now = Date.now() } = {}) {
  if (now < laterAt + REMIND_LATER_MS) return 0;
  const unsaved = history.filter((h) => h.savedAt > lastAt);
  if (!unsaved.length) return 0;
  const since = lastAt || unsaved.reduce((m, h) => Math.min(m, h.savedAt), now);
  return unsaved.length >= 10 || now - since >= 7 * DAY ? unsaved.length : 0;
}
