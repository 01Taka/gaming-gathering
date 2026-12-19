// 下書きをブラウザの中（IndexedDB）に保存する。
// 同じPC・同じブラウザでしか見えないので、別のPCで続けるときはバックアップZIPを使う。

const DB_NAME = "gg-studio";
const STORE = "drafts";
const KEY = "current";

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run(mode, fn) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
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
