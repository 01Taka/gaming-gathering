// コメントの受け口（tools/comments/Code.gs）を、にせの Google のサービスの上で動かす。comments のテストで使う
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import vm from "node:vm";

export const CODE = readFileSync(new URL("../tools/comments/Code.gs", import.meta.url), "utf8");
export const PASSPHRASE = "ひみつ";
export const sha256 = (text) => createHash("sha256").update(text).digest("hex");

function fakeSheet(rows = []) {
  let maxRows = 3; // すぐ足りなくなるようにする
  let maxCols = 5;
  return {
    rows,
    getLastRow: () => rows.length,
    getMaxRows: () => Math.max(maxRows, rows.length),
    getMaxColumns: () => maxCols,
    insertRowsAfter: (_, n) => (maxRows += n),
    insertColumnsAfter: (_, n) => (maxCols += n),
    setFrozenRows() {},
    getRange(row, col, height = 1, width = 1) {
      const range = {
        getValues: () =>
          rows
            .slice(row - 1, row - 1 + height)
            .map((r) => Array.from({ length: width }, (_, i) => r[col - 1 + i] ?? "")),
        setValues(values) {
          assert.ok(row + height - 1 <= maxRows && col + width - 1 <= maxCols, "シートの外");
          values.forEach((v, y) => {
            assert.equal(v.length, width);
            rows[row - 1 + y] = v;
          });
          return range;
        },
        setValue: (v) => ((rows[row - 1][col - 1] = v), range),
        setNumberFormat: () => range,
        setFontWeight: () => range,
        setDataValidation: () => range,
      };
      return range;
    },
  };
}

/** works: 公開中の作品 [{ key, member, title }]、keys: 作品の鍵の行 [メンバーID, 作品ID, ハッシュ] */
export function openBox({ works = [], keys = [] } = {}) {
  const sheets = {};
  const cache = new Map();
  const props = { COMMENT_PASSPHRASE: PASSPHRASE, KEY_SHEET: "key-sheet" };
  const keyRows = [["メンバーID", "作品ID", "鍵のハッシュ"], ...keys];
  const site = { works, status: 200, fetched: 0 };
  const clock = { now: null };
  class FakeDate extends Date {
    constructor(...args) {
      super(...(args.length || clock.now === null ? args : [clock.now]));
    }
    static now() {
      return clock.now ?? Date.now();
    }
  }
  const rule = { requireValueInList: () => rule, build: () => rule };
  const context = vm.createContext({
    Date: FakeDate,
    console: { log() {}, warn() {}, error() {} },
    SpreadsheetApp: {
      flush() {},
      newDataValidation: () => rule,
      getActiveSpreadsheet: () => ({
        getSheetByName: (n) => sheets[n] ?? null,
        insertSheet: (n) => (sheets[n] = fakeSheet()),
      }),
      openById: (id) => {
        assert.equal(id, "key-sheet");
        return { getSheetByName: (n) => (n === "作品の鍵" ? fakeSheet(keyRows) : null) };
      },
    },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    CacheService: {
      getScriptCache: () => ({ get: (k) => cache.get(k) ?? null, put: (k, v) => cache.set(k, v) }),
    },
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: (name) => props[name] ?? null }),
    },
    UrlFetchApp: {
      fetch: (url) => {
        assert.equal(url, "https://p-kenn.github.io/gaming-gathering/works.json");
        site.fetched++;
        return {
          getResponseCode: () => site.status,
          getContentText: () => JSON.stringify({ works: site.works }),
        };
      },
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 1 },
      Charset: { UTF_8: 1 },
      computeDigest: (_, text) => [...new Int8Array(createHash("sha256").update(text).digest())],
    },
    ContentService: {
      MimeType: { JSON: 1 },
      createTextOutput: (text) => ({ setMimeType: () => text }),
    },
  });
  vm.runInContext(CODE, context);
  vm.runInContext("setup()", context);
  return {
    context,
    props,
    site,
    clock,
    cache,
    keyRows,
    comments: sheets["コメント"].rows,
    blocked: sheets["止める端末"].rows,
    post: (body) => JSON.parse(context.doPost({ postData: { contents: JSON.stringify(body) } })),
  };
}
