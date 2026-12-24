// 全作品のバックアップ（1つの ZIP）の中身と、読み込むときの合流のしかた。画面や保存にはよらない計算だけを置く。
//   gg-backup.json … 目印と保存した日時
//   works.json     … 作品（今のコード、依頼文の入力、「できない」の記録、作品の鍵、提出の状態）
//   history.json   … これまでのバージョン。似たコードが続くので、1つのファイルにまとめるとよく縮む
//   own.json       … オリジナル素材の名前・ジャンル・フォルダ。ファイルは assets/<id>.<拡張子>
import { ASSET_TYPES, GENRES, OWN_ID_RE, type ZipFile } from "../../packages/shared/src/index.ts";
import {
  type Everything,
  type HistoryItem,
  newProjectKey,
  type OwnAsset,
  type Project,
} from "./db.ts";

/** ZIP から読んだもの（版の番号 seq は、ブラウザに書き込むときに付く） */
type Incoming = Omit<Everything, "history"> & { history: Omit<HistoryItem, "seq">[] };
/** 1つの作品と、その版 */
type Work = { project: Project; history: Omit<HistoryItem, "seq">[] };

export const BACKUP_MARK = "gg-backup.json";
/** 展開したあとの大きさの上限（壊れたファイルや、わざと大きくしたファイルでブラウザを止めないため） */
export const BACKUP_MAX_BYTES = 2000 * 1024 * 1024;

function base64ToBytes(dataUrl: string) {
  const bin = atob(dataUrl.slice(dataUrl.indexOf(",") + 1));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToBase64(bytes: Uint8Array) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

/** ZIP に入れるファイル。学籍番号などの設定は入れない */
export function backupFiles({ projects, history, own }: Everything, savedAt = Date.now()) {
  const json = (name: string, value: unknown) => ({ name, data: JSON.stringify(value) });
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
export function readBackup(files: ZipFile[]): Incoming {
  const byName = new Map(files.map((f) => [f.name, f.data]));
  const json = (name: string) => {
    if (!byName.has(name)) throw new Error(`${name} が入っていません`);
    return JSON.parse(new TextDecoder().decode(byName.get(name)));
  };
  // 人が作り直した ZIP かもしれないので、中身は型のとおりとは限らない。使うところを確かめる
  const list = <T>(name: string): T[] => {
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
  const isMap = (v: unknown) => v && typeof v === "object" && !Array.isArray(v);
  const own: OwnAsset[] = [];
  for (const a of list<OwnAsset>("own.json")) {
    const type = ASSET_TYPES[a.ext];
    const data = byName.get(`assets/${a.id}.${a.ext}`);
    if (!type || !data || !OWN_ID_RE.test(a.id) || GENRES[a.genre]?.kind !== type.kind) continue;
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
  const projects = list<Project>("works.json")
    .filter((p) => typeof p.key === "string" && p.key && typeof p.code === "string")
    .map((p) => ({
      ...p,
      requests: Array.isArray(p.requests) ? p.requests : [],
      prompts: isMap(p.prompts) ? p.prompts : {},
    }));
  const history = list<HistoryItem>("history.json").filter(
    (h) => typeof h.gameId === "string" && typeof h.code === "string" && Number(h.savedAt) > 0,
  );
  return { projects, history, own };
}

const newest = (list: { savedAt: number }[]) => list.reduce((m, h) => Math.max(m, h.savedAt), 0);

/** a の最後のバージョンまで、b も持っているか（b が a と同じか、その先に進んでいるか） */
function includesLatest(a: Work, b: Work): boolean {
  const last = newest(a.history);
  return last ? b.history.some((h) => h.savedAt === last) : a.project.code === b.project.code;
}

/** 鍵がないほうが残るときは、もう片方の鍵を引き継ぐ（出し直せなくならないように） */
function keepKey(winner: Project, loser: Project): Project {
  if (winner.submitKey || !loser.submitKey) return winner;
  return { ...winner, submitKey: loser.submitKey, submittedAs: loser.submittedAs };
}

/**
 * バックアップを今のデータに合流させる計画を立てる。今あるものは何も消さない。
 *   ・ない作品は足す
 *   ・同じ作品は、先に進んでいるほうを残す（同じところなら、あとで保存したほう）
 *   ・両方が別々に進んでいたら、バックアップのほうを別の作品として足す
 * 返すのは、書き込むものと、それぞれの数
 */
export function planRestore(local: Incoming, incoming: Incoming, { makeKey = newProjectKey } = {}) {
  const counts = { added: 0, updated: 0, kept: 0, both: 0, own: 0 };
  const out: Incoming & { counts: typeof counts } = { projects: [], history: [], own: [], counts };

  // 素材: ID はコードに書いてあるので変えない。ない ID だけ足す（登録したあとで中身は変わらない）
  const localOwn = new Set(local.own.map((a) => a.id));
  out.own = incoming.own.filter((a) => !localOwn.has(a.id));
  counts.own = out.own.length;

  const historyOf = (data: Incoming, key: string) => data.history.filter((h) => h.gameId === key);
  for (const p of incoming.projects) {
    const theirs = { project: p, history: historyOf(incoming, p.key) };
    const mine = local.projects.find((o) => o.key === p.key);
    if (!mine) {
      out.projects.push(p);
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
      out.projects.push({ ...p, key, copyOf: copyMark(theirs) });
      out.history.push(...theirs.history.map((h) => ({ ...h, gameId: key })));
      counts.both++;
      continue;
    }
    const takeTheirs =
      localHasTheirs && theyHaveLocal ? (p.updatedAt ?? 0) > (mine.updatedAt ?? 0) : theyHaveLocal;
    const winner = takeTheirs ? keepKey(p, mine) : keepKey(mine, p);
    if (winner !== mine) out.projects.push(winner);
    const have = new Set(ours.history.map((h) => h.savedAt));
    out.history.push(...theirs.history.filter((h) => !have.has(h.savedAt)));
    counts[takeTheirs ? "updated" : "kept"]++;
  }
  return out;
}

/** どのバックアップの、どこまで進んだ作品の写しか */
function copyMark({ project, history }: Work): string {
  return `${project.key}:${newest(history)}`;
}

// ---------------- お知らせ ----------------

const DAY = 24 * 60 * 60 * 1000;
/** あとで、を押したあと、次に知らせるまで */
const REMIND_LATER_MS = 3 * DAY;

/** すすめるまでの、まだ保存していないバージョンの数と日数（1つでもあって、その日数がたったとき） */
const REMIND = { count: 10, days: 7 };
/** スマホでは早めに。iPhone の Safari は、7日さわらなかったサイトの保存データを消すため */
const REMIND_PHONE = { count: 5, days: 2 };

/** まだ保存していないバージョン（history は全作品のもの）の数。バックアップをすすめないときは 0 */
export function backupDue(
  history: { savedAt: number }[],
  { lastAt = 0, laterAt = 0, now = Date.now(), phone = false } = {},
) {
  if (now < laterAt + REMIND_LATER_MS) return 0;
  const unsaved = history.filter((h) => h.savedAt > lastAt);
  if (!unsaved.length) return 0;
  const { count, days } = phone ? REMIND_PHONE : REMIND;
  const since = lastAt || unsaved.reduce((m, h) => Math.min(m, h.savedAt), now);
  return unsaved.length >= count || now - since >= days * DAY ? unsaved.length : 0;
}
