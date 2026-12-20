// 下書きをブラウザの中（IndexedDB）に保存する。
// 同じPC・同じブラウザでしか見えないので、別のPCで続けるときはバックアップZIPを使う。

const DB_NAME = "gg-studio";
const STORE = "drafts";
const HISTORY = "history";
const KEY = "current";
/** 1つの作品につき残すバージョンの数 */
const HISTORY_LIMIT = 100;

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      if (!db.objectStoreNames.contains(HISTORY)) {
        db.createObjectStore(HISTORY, { keyPath: "seq", autoIncrement: true });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run(mode, fn, storeName = STORE) {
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

/** @returns {Promise<object | undefined>} */
export function loadDraft() {
  return run("readonly", (s) => s.get(KEY));
}

export function saveDraft(draft) {
  return run("readwrite", (s) => s.put(draft, KEY));
}

/**
 * これまでのバージョン（新しい順）
 * @returns {Promise<{ seq: number, gameId: string, ver: number | null, title: string, code: string, savedAt: number }[]>}
 */
export async function listHistory(gameId) {
  const all = await run("readonly", (s) => s.getAll(), HISTORY);
  return all.filter((h) => h.gameId === gameId).sort((a, b) => b.seq - a.seq);
}

/** コードをバージョンとして残す。同じコードがもう残っていれば何もしない（戻したときなど） */
export async function addHistory(entry) {
  const list = await listHistory(entry.gameId);
  if (list.some((h) => h.code === entry.code)) return false;
  await run("readwrite", (s) => s.add({ ...entry, savedAt: Date.now() }), HISTORY);
  for (const old of list.slice(HISTORY_LIMIT - 1)) {
    await run("readwrite", (s) => s.delete(old.seq), HISTORY);
  }
  return true;
}
