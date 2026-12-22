// 作品（下書き）とバージョンを、ブラウザの中（IndexedDB）に保存する。
// 同じPC・同じブラウザでしか見えないので、別のPCで続けるときはバックアップの ZIP を使う（backup.js）。

import { migrateProjects } from "./own-assets.js";

const DB_NAME = "gg-studio";
const SETTINGS = "drafts"; // 設定（setting:<名前>）を入れる場所
const PROJECTS = "projects";
const HISTORY = "history";
const OUTBOX = "outbox";
const OWN = "ownAssets"; // オリジナル素材（全作品で共有）
/** 1つの作品につき残すバージョンの数 */
const HISTORY_LIMIT = 100;

function open() {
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

async function run(storeName, mode, fn) {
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

export function newProjectKey() {
  return `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

// ---------------- 設定（学籍番号・最後に開いた作品） ----------------

export function getSetting(name) {
  return run(SETTINGS, "readonly", (s) => s.get(`setting:${name}`));
}

export function setSetting(name, value) {
  return run(SETTINGS, "readwrite", (s) => s.put(value, `setting:${name}`));
}

// ---------------- 作品 ----------------

/** @returns {Promise<object[]>} 新しく更新された順 */
export async function listProjects() {
  const all = await run(PROJECTS, "readonly", (s) => s.getAll());
  return all.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
}

export function saveProject(project) {
  return run(PROJECTS, "readwrite", (s) => s.put({ ...project, updatedAt: Date.now() }));
}

export async function deleteProject(key) {
  await run(PROJECTS, "readwrite", (s) => s.delete(key));
  for (const h of await listHistory(key)) {
    await run(HISTORY, "readwrite", (s) => s.delete(h.seq));
  }
}

// ---------------- オリジナル素材（全作品で共有） ----------------

/** 全作品のバックアップに入れるもの。1回の読み取りでそろえる（途中で書き換わらないように） */
export async function readEverything() {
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
export async function writeRestored({ projects, history, own }) {
  const db = await open();
  try {
    await new Promise((resolve, reject) => {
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

/** 作品とオリジナル素材をまとめて書き換える（途中で止まっても片方だけにならないように） */
async function updateOwn(change) {
  const db = await open();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction([PROJECTS, OWN], "readwrite");
      const projectStore = tx.objectStore(PROJECTS);
      const ownStore = tx.objectStore(OWN);
      const projects = projectStore.getAll();
      const assets = ownStore.getAll();
      assets.onsuccess = () => change({ projectStore, ownStore }, projects.result, assets.result);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** @returns {Promise<object[]>} 追加した順 */
export async function listOwnAssets() {
  const all = await run(OWN, "readonly", (s) => s.getAll());
  return all.sort((a, b) => (a.addedAt ?? 0) - (b.addedAt ?? 0));
}

export function saveOwnAsset(asset) {
  return run(OWN, "readwrite", (s) => s.put(asset));
}

/** 素材を消し、どの作品の割り当てからも外す */
export function deleteOwnAsset(id) {
  return updateOwn(({ projectStore, ownStore }, projects) => {
    ownStore.delete(id);
    for (const p of projects) {
      const own = Object.entries(p.own ?? {});
      const left = own.filter(([, assetId]) => assetId !== id);
      if (left.length !== own.length) projectStore.put({ ...p, own: Object.fromEntries(left) });
    }
  });
}

/** 素材を作品ごとに持っていた前の版のデータを、共有の素材に移す（はじめて開いたときに1回だけ動く） */
export function moveAssetsToShared() {
  return updateOwn(({ projectStore, ownStore }, projects, assets) => {
    const moved = migrateProjects(projects, assets);
    for (const a of moved.added) ownStore.put(a);
    for (const p of moved.projects) projectStore.put(p);
  });
}

// ---------------- バージョン ----------------

/**
 * その作品のこれまでのバージョン（新しい順）
 * @returns {Promise<{ seq: number, gameId: string, ver: number | null, title: string, code: string, savedAt: number }[]>}
 */
export async function listHistory(projectKey) {
  const all = await run(HISTORY, "readonly", (s) => s.getAll());
  return all.filter((h) => h.gameId === projectKey).sort((a, b) => b.seq - a.seq);
}

/** コードをバージョンとして残す。同じコードがもう残っていれば何もしない（戻したときなど） */
export async function addHistory(entry) {
  const list = await listHistory(entry.gameId);
  if (list.some((h) => h.code === entry.code)) return false;
  await run(HISTORY, "readwrite", (s) => s.add({ ...entry, savedAt: Date.now() }));
  for (const old of list.slice(HISTORY_LIMIT - 1)) {
    await run(HISTORY, "readwrite", (s) => s.delete(old.seq));
  }
  return true;
}

/** 記録した版を書き換える（タイトルや安全な名前だけを直したとき） */
export function putHistory(entry) {
  return run(HISTORY, "readwrite", (s) => s.put(entry));
}

// ---------------- 開発者への送信（改善案・できないこと） ----------------

/** @returns {Promise<{ fp: string, state: "pending" | "sent", item: object, at: number } | undefined>} */
export function getOutbox(fp) {
  return run(OUTBOX, "readonly", (s) => s.get(fp));
}

export function putOutbox(entry) {
  return run(OUTBOX, "readwrite", (s) => s.put(entry));
}

export async function listPendingOutbox() {
  const all = await run(OUTBOX, "readonly", (s) => s.getAll());
  return all.filter((e) => e.state === "pending").sort((a, b) => a.at - b.at);
}
