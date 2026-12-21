// 作品（下書き）とバージョンを、ブラウザの中（IndexedDB）に保存する。
// 同じPC・同じブラウザでしか見えないので、別のPCで続けるときはバックアップZIPを使う。

const DB_NAME = "gg-studio";
const SETTINGS = "drafts"; // 最初の版では下書きを入れていた場所。今は設定と、古い下書きの引っ越し元
const PROJECTS = "projects";
const HISTORY = "history";
const OUTBOX = "outbox";
const LEGACY_KEY = "current";
/** 1つの作品につき残すバージョンの数 */
const HISTORY_LIMIT = 100;

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 4);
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
  await migrateLegacy();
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

/** 下書きが1つだけだった版のデータを、作品の1つとして引っ越す */
async function migrateLegacy() {
  const legacy = await run(SETTINGS, "readonly", (s) => s.get(LEGACY_KEY));
  if (!legacy || typeof legacy.code !== "string") return;
  await run(PROJECTS, "readwrite", (s) =>
    s.put({
      key: newProjectKey(),
      code: legacy.code,
      assets: legacy.assets ?? [],
      gameId: legacy.gameId ?? "",
      updatedAt: legacy.updatedAt ?? Date.now(),
    }),
  );
  if (legacy.studentId && !(await getSetting("studentId"))) {
    await setSetting("studentId", legacy.studentId);
  }
  await run(SETTINGS, "readwrite", (s) => s.delete(LEGACY_KEY));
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
