// 作品（下書き）とバージョンを、ブラウザの中（IndexedDB）に保存する。
// 同じPC・同じブラウザでしか見えないので、別のPCで続けるときはバックアップの ZIP を使う（backup.js）。

import type { Genre, Notes } from "../../packages/shared/src/index.ts";
import type { FeedbackItem } from "./feedback.ts";
import { commonId } from "./own-assets.js";

/** 作品の鍵で提出したときの ID */
export type SubmittedAs = { memberId: string; gameId: string };

/** 最後の提出・移動の結果（submit.js の submitStage が段階を決める） */
export type LastSubmit = {
  kind: "submit" | "move";
  /** 受付番号。送っている途中は "" */
  ticket: string;
  state: string;
  at: number;
  gameId: string;
  launch?: string;
  merged?: boolean;
  message?: string;
  prUrl?: string;
  timeout?: boolean;
  memberId?: string;
  codeHash?: string;
  from?: string;
  to?: string;
};

/** AI の「できない」答え（#GG-REQUEST） */
export type SavedRequest = {
  /** 開発者向け */
  text: string;
  /** 生徒向け */
  student?: string;
  /** できないこと */
  summary?: string;
  ver?: number | null;
  /** このときのエンジンのバージョン */
  engine?: string;
  at?: number;
};

/** 素材エディタの変更のうち、まだコードに入っていないもの（asset-work.js） */
export type Wishes = {
  imports: Record<string, boolean>;
  standIns: Record<string, string | null>;
  swaps: Record<string, string>;
};

/** 開発エディタの入力欄の中身 { [欄]: 文字 } */
export type FormValues = Record<string, string>;

/** 作品（ブラウザに保存する形） */
export type Project = {
  key: string;
  code: string;
  /** 作品ID */
  gameId: string;
  wishes: Wishes;
  /** サムネイルの絵と、撮ったときのゲームの中身の印（cover.js） */
  cover: { image: string; base: string } | null;
  /** コードを貼るたびに、サムネイルを自動で撮り直す */
  coverAuto: boolean;
  /** 裏で撮るときの動き */
  coverInput: "random" | "none";
  /** 自動更新をオフにしてから、絵が変わっていない */
  coverKept: boolean;
  /** 前のサムネイルの絵（新しい順） */
  coverPast: string[];
  requests: SavedRequest[];
  /** 開発エディタで選んでいる状況 */
  purpose: string;
  /** 開発エディタの入力欄（状況ごと） */
  prompts: Record<string, FormValues>;
  /** 作品の鍵（はじめて提出したときに作る） */
  submitKey: string;
  submittedAs: SubmittedAs | null;
  lastSubmit: LastSubmit | null;
  /** 「マウスとキーの両方を使います」のお知らせを出した */
  toldBoth: boolean;
  /** 最新のコードの版と、その元にした版 */
  basedOn?: { ver: number | null; prev: number | null } | null;
  /** バックアップから足した別の版なら、もとの作品 */
  copyOf?: string;
  updatedAt?: number;
};

/** 記録した版 */
export type HistoryItem = {
  seq: number;
  /** 作品の key（作品ID ではない） */
  gameId: string;
  ver: number | null;
  title: string;
  code: string;
  notes?: Notes | null;
  /** このときのエンジンのバージョン */
  engine?: string;
  savedAt: number;
};

/** オリジナル素材（全作品で共有） */
export type OwnAsset = {
  id: string;
  label: string;
  genre: Genre;
  folder: string;
  ext: string;
  size: number;
  dataUrl: string;
  addedAt: number;
};

/** 開発者へ送るもの（feedback.js） */
type OutboxEntry = { fp: string; state: "pending" | "sent"; item: FeedbackItem; at: number };

const DB_NAME = "gg-studio";
const SETTINGS = "drafts"; // 設定（setting:<名前>）を入れる場所
const PROJECTS = "projects";
const HISTORY = "history";
const OUTBOX = "outbox";
const OWN = "ownAssets"; // オリジナル素材（全作品で共有）
/** 1つの作品につき残すバージョンの数 */
const HISTORY_LIMIT = 100;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 5);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SETTINGS)) db.createObjectStore(SETTINGS);
      if (!db.objectStoreNames.contains(HISTORY)) {
        db.createObjectStore(HISTORY, { keyPath: "seq", autoIncrement: true });
      }
      if (!db.objectStoreNames.contains(PROJECTS)) {
        db.createObjectStore(PROJECTS, { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains(OUTBOX)) {
        db.createObjectStore(OUTBOX, { keyPath: "fp" });
      }
      if (!db.objectStoreNames.contains(OWN)) db.createObjectStore(OWN, { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(
  storeName: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const req = fn(tx.objectStore(storeName));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export function newProjectKey(): string {
  return `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** 空き容量が足りないときなどに、ブラウザが作品を自動で消さないように頼む（断られても、今までどおり動く） */
export async function askPersist() {
  try {
    if (!(await navigator.storage?.persisted())) await navigator.storage?.persist();
  } catch {
    // 頼めないブラウザでは何もしない
  }
}

// ---------------- 設定（学籍番号・最後に開いた作品） ----------------

export function getSetting<T>(name: string): Promise<T | undefined> {
  return run<T | undefined>(SETTINGS, "readonly", (s) => s.get(`setting:${name}`));
}

export function setSetting(name: string, value: unknown) {
  return run(SETTINGS, "readwrite", (s) => s.put(value, `setting:${name}`));
}

// ---------------- 作品 ----------------

/** 新しく更新された順 */
export async function listProjects() {
  const all = await run<Project[]>(PROJECTS, "readonly", (s) => s.getAll());
  return all.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
}

export function saveProject(project: Project) {
  return run(PROJECTS, "readwrite", (s) => s.put({ ...project, updatedAt: Date.now() }));
}

export async function deleteProject(key: string) {
  await run(PROJECTS, "readwrite", (s) => s.delete(key));
  for (const h of await listHistory(key)) {
    await run(HISTORY, "readwrite", (s) => s.delete(h.seq));
  }
}

// ---------------- オリジナル素材（全作品で共有） ----------------

type Everything = { projects: Project[]; history: HistoryItem[]; own: OwnAsset[] };

/** 全作品のバックアップに入れるもの。1回の読み取りでそろえる（途中で書き換わらないように） */
export async function readEverything(): Promise<Everything> {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction([PROJECTS, HISTORY, OWN], "readonly");
      const projects = tx.objectStore(PROJECTS).getAll();
      const history = tx.objectStore(HISTORY).getAll();
      const own = tx.objectStore(OWN).getAll();
      tx.oncomplete = () =>
        resolve({ projects: projects.result, history: history.result, own: own.result });
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** バックアップから合流するものを書き込む。途中で失敗したら、何も書き込まれない */
export async function writeRestored({
  projects,
  history,
  own,
}: Omit<Everything, "history"> & { history: Omit<HistoryItem, "seq">[] }) {
  const db = await open();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([PROJECTS, HISTORY, OWN], "readwrite");
      for (const p of projects) tx.objectStore(PROJECTS).put(p);
      for (const h of history) tx.objectStore(HISTORY).add(h);
      for (const a of own) tx.objectStore(OWN).put(a);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** 追加した順 */
export async function listOwnAssets() {
  const all = await run<OwnAsset[]>(OWN, "readonly", (s) => s.getAll());
  return all.sort((a, b) => (a.addedAt ?? 0) - (b.addedAt ?? 0));
}

export function saveOwnAsset(asset: OwnAsset) {
  return run(OWN, "readwrite", (s) => s.put(asset));
}

/** 素材を消す（作品のコードは変えない。代わりの素材になる） */
export function deleteOwnAsset(id: string) {
  return run(OWN, "readwrite", (s) => s.delete(id));
}

/** コードに書ける ID がない素材（共通の ID になる前に登録したもの）に、ID を付け直す */
export async function giveOwnIds() {
  for (const a of await listOwnAssets()) {
    const id = commonId(a);
    if (id === a.id) continue;
    await saveOwnAsset({ ...a, id });
    await deleteOwnAsset(a.id);
  }
}

// ---------------- バージョン ----------------

/** その作品のこれまでのバージョン（新しい順） */
export async function listHistory(projectKey: string) {
  const all = await run<HistoryItem[]>(HISTORY, "readonly", (s) => s.getAll());
  return all.filter((h) => h.gameId === projectKey).sort((a, b) => b.seq - a.seq);
}

/** コードをバージョンとして残す。同じコードがもう残っていれば何もしない（戻したときなど） */
export async function addHistory(entry: Omit<HistoryItem, "seq" | "savedAt">) {
  const list = await listHistory(entry.gameId);
  if (list.some((h) => h.code === entry.code)) return false;
  await run(HISTORY, "readwrite", (s) => s.add({ ...entry, savedAt: Date.now() }));
  for (const old of list.slice(HISTORY_LIMIT - 1)) {
    await run(HISTORY, "readwrite", (s) => s.delete(old.seq));
  }
  return true;
}

/** 記録した版を書き換える（タイトルや安全な名前だけを直したとき） */
export function putHistory(entry: HistoryItem) {
  return run(HISTORY, "readwrite", (s) => s.put(entry));
}

// ---------------- 開発者への送信（改善案・できないこと） ----------------

export function getOutbox(fp: string) {
  return run<OutboxEntry | undefined>(OUTBOX, "readonly", (s) => s.get(fp));
}

export function putOutbox(entry: OutboxEntry) {
  return run(OUTBOX, "readwrite", (s) => s.put(entry));
}

export async function listPendingOutbox() {
  const all = await run<OutboxEntry[]>(OUTBOX, "readonly", (s) => s.getAll());
  return all.filter((e) => e.state === "pending").sort((a, b) => a.at - b.at);
}
