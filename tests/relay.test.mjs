// 提出の中継（tools/submit-relay/Code.gs）を、にせの Google のサービスとにせの GitHub の上で動かして確かめる（npm test）
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign, verify } from "node:crypto";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const CODE = readFileSync(new URL("../tools/submit-relay/Code.gs", import.meta.url), "utf8");
const REPO = "club/games";
const APP_ID = "12345";
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const PKCS1 = privateKey.export({ type: "pkcs1", format: "pem" }); // GitHub がくれる形
const PKCS8 = privateKey.export({ type: "pkcs8", format: "pem" });

// ---------------- にせの Google のサービス ----------------

/** Apps Script のバイト列は -128〜127 */
const signed = (buf) => [...buf].map((b) => (b > 127 ? b - 256 : b));
const toBuffer = (v) => {
  if (typeof v === "string") return Buffer.from(v, "utf8");
  assert.ok(
    v.every((b) => b >= -128 && b <= 127),
    "Apps Script のバイトの範囲を出ている",
  );
  return Buffer.from(v.map((b) => b & 0xff));
};

const Utilities = {
  Charset: { UTF_8: "utf8" },
  DigestAlgorithm: { SHA_256: "sha256" },
  base64Encode: (v) => toBuffer(v).toString("base64"),
  base64EncodeWebSafe: (v) =>
    toBuffer(v).toString("base64").replaceAll("+", "-").replaceAll("/", "_"),
  base64Decode: (s) => signed(Buffer.from(s, "base64")),
  computeDigest: (_algorithm, text) => signed(createHash("sha256").update(text).digest()),
  computeRsaSha256Signature(text, pem) {
    // 本物の Apps Script は PKCS#8 しか読めない
    if (!/^-----BEGIN PRIVATE KEY-----\n/.test(pem)) throw new Error("Invalid argument: key");
    return signed(sign("sha256", Buffer.from(text), pem));
  },
};

function fakeSheet() {
  const rows = [];
  const range = (row, col, height = 1, width = 1) => ({
    getValues: () =>
      Array.from({ length: height }, (_, y) =>
        Array.from({ length: width }, (_, x) => rows[row - 1 + y]?.[col - 1 + x] ?? ""),
      ),
    setValues(values) {
      values.forEach((line, y) =>
        line.forEach((v, x) => {
          (rows[row - 1 + y] ||= [])[col - 1 + x] = v;
        }),
      );
      return this;
    },
    setValue(v) {
      return this.setValues([[v]]);
    },
    setFontWeight: () => {},
    setNumberFormat: () => {},
  });
  return {
    rows,
    getRange: range,
    getLastRow: () => rows.length,
    setFrozenRows: () => {},
    appendRow: (row) => rows.push([...row]),
    deleteRow: (index) => rows.splice(index - 1, 1),
  };
}

// ---------------- にせの GitHub ----------------

/** JWT を GitHub と同じように確かめる */
function checkJwt(jwt) {
  const [head, claims, signature] = jwt.split(".");
  assert.doesNotMatch(jwt, /[=+/]/, "JWT は base64url（= なし）");
  const read = (part) => JSON.parse(Buffer.from(part, "base64url"));
  assert.equal(read(head).alg, "RS256");
  const { iat, exp, iss } = read(claims);
  const now = Date.now() / 1000;
  assert.ok(iat <= now && exp > now && exp <= now + 600, "JWT の期限は10分まで");
  return (
    iss === APP_ID &&
    verify(
      "sha256",
      Buffer.from(`${head}.${claims}`),
      publicKey,
      Buffer.from(signature, "base64url"),
    )
  );
}

/** @param overrides 返事を差し替える: { "get /path": [status, body] } */
function fakeGitHub(overrides = {}) {
  const calls = [];
  const valid = new Set();
  let issued = 0;
  const R = `/repos/${REPO}`;
  const answers = {
    [`get ${R}`]: [200, { full_name: REPO, default_branch: "main" }],
    [`get ${R}/git/ref/heads/main`]: [200, { object: { sha: "abc" } }],
    [`post ${R}/git/refs`]: [201, {}],
    [`put ${R}/contents/submission.json`]: [201, {}],
    [`get ${R}/actions/workflows/submission.yml`]: [200, {}],
    [`post ${R}/actions/workflows/submission.yml/dispatches`]: [204, null],
    ...overrides,
  };
  const answer = (method, path, token, body) => {
    const name = `${method} ${path}`;
    if (path === `${R}/installation` || path.startsWith("/app/")) {
      if (!checkJwt(token)) return [401, { message: "bad jwt" }];
      if (overrides[name]) return overrides[name];
      if (path === `${R}/installation`) return [200, { id: 77 }];
      assert.equal(name, "post /app/installations/77/access_tokens");
      assert.deepEqual(body, {
        repositories: ["games"],
        permissions: { contents: "write", actions: "write" },
      });
      const t = `ghs_${++issued}`;
      valid.add(t);
      return [201, { token: t }];
    }
    if (!valid.has(token)) return [401, { message: "Bad credentials" }];
    if (method === "delete") return [204, null];
    return answers[name] || [404, { message: "Not Found" }];
  };
  return {
    calls,
    revokeAll: () => valid.clear(),
    issued: () => issued,
    fetch(url, options) {
      const path = url.replace("https://api.github.com", "");
      const body = options.payload && JSON.parse(options.payload);
      const token = options.headers.Authorization.replace("Bearer ", "");
      calls.push({ name: `${options.method} ${path}`, body });
      const [status, json] = answer(options.method, path, token, body);
      return {
        getResponseCode: () => status,
        getContentText: () => (json ? JSON.stringify(json) : ""),
      };
    },
  };
}

// ---------------- 中継を起動する ----------------

function startRelay({ props = {}, github = fakeGitHub() } = {}) {
  const properties = {
    GITHUB_APP_ID: APP_ID,
    GITHUB_APP_PRIVATE_KEY: PKCS1,
    GITHUB_REPO: REPO,
    RELAY_SECRET: "s3cret",
    ...props,
  };
  const sheets = {};
  const cache = new Map();
  const log = [];
  const relay = vm.createContext({
    Utilities,
    UrlFetchApp: github,
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: (name) => properties[name] ?? null }),
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => cache.get(k) ?? null,
        put(k, v, seconds) {
          assert.ok(seconds <= 21600);
          cache.set(k, v);
        },
        remove: (k) => cache.delete(k),
      }),
    },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
    SpreadsheetApp: {
      flush: () => {},
      getActiveSpreadsheet: () => ({
        getSheetByName: (name) => sheets[name] || null,
        insertSheet: (name) => (sheets[name] = fakeSheet()),
      }),
    },
    ContentService: {
      MimeType: { JSON: "json" },
      createTextOutput: (text) => ({ setMimeType: () => text }),
    },
    console: { log: (m) => log.push(m), error: (e) => log.push(e.message) },
  });
  vm.runInContext(CODE, relay);
  relay.setup();
  const post = (body) => JSON.parse(relay.doPost({ postData: { contents: JSON.stringify(body) } }));
  return { relay, github, properties, sheets, log, post };
}

const KEY = "a".repeat(64);
const WORK = {
  action: "submit",
  memberId: "2026-able-acorn",
  gameId: "k7q2xm4p",
  key: KEY,
  title: "テスト",
  code: "GG.defineGame({ /* 日本語 */ })",
};
const names = (github) => github.calls.map((c) => c.name.replace(`/repos/${REPO}`, ""));

// 提出 → 結果 → 起動テスト → 移動 の通し
{
  const { relay, post, github, sheets } = startRelay();
  const sent = post(WORK);
  assert.equal(sent.ok, true, JSON.stringify(sent));
  assert.deepEqual(names(github), [
    "get /installation",
    "post /app/installations/77/access_tokens",
    "get ",
    "get /git/ref/heads/main",
    "post /git/refs",
    "put /contents/submission.json",
    "post /actions/workflows/submission.yml/dispatches",
  ]);
  const put = github.calls.find((c) => c.name.startsWith("put ")).body;
  assert.equal(put.branch, `inbox/${sent.ticket}`);
  assert.equal(JSON.parse(Buffer.from(put.content, "base64")).code, WORK.code);
  assert.deepEqual(github.calls.at(-1).body, {
    ref: "main",
    inputs: {
      mode: "submit",
      ticket: sent.ticket,
      member: WORK.memberId,
      game: WORK.gameId,
      from: "",
    },
  });
  // 鍵はハッシュだけを残す
  assert.ok(!JSON.stringify(sheets["作品の鍵"].rows).includes(KEY));

  // 記録の右端に、受け付けた中継の版が入る
  const [headers, row] = sheets["提出の記録"].rows;
  const { version } = JSON.parse(relay.doGet());
  assert.match(version, /^\d{4}-\d\d-\d\d/);
  assert.equal(headers.at(-1), "中継の版");
  assert.equal(row.length, headers.length);
  assert.equal(row.at(-1), version);
  assert.equal(row[headers.indexOf("タイトル")], WORK.title);

  const { ticket } = sent;
  assert.equal(post({ action: "status", ticket }).state, "受付");
  const move = { ...WORK, action: "move", fromMemberId: WORK.memberId, memberId: "2026-bold-bear" };
  assert.equal(post(move).code, "busy", "チェックが終わる前は移せない");
  assert.equal(post({ action: "report", secret: "x", ticket, state: "ok" }).code, "secret");
  assert.equal(post({ action: "report", secret: "s3cret", ticket, state: "ok" }).ok, true);
  assert.equal(post({ action: "launch", secret: "s3cret", ticket, state: "ok" }).ok, true);
  assert.equal(post({ action: "status", ticket }).launch, "ok");

  // 別の鍵では上書きできない
  assert.equal(post({ ...WORK, key: "b".repeat(64) }).code, "key");

  const moved = post(move);
  assert.equal(moved.ok, true, JSON.stringify(moved));
  assert.equal(github.calls.at(-1).body.inputs.mode, "move");
  post({ action: "report", secret: "s3cret", ticket: moved.ticket, state: "ok" });
  assert.equal(sheets["作品の鍵"].rows[1][0], "2026-bold-bear");

  // 自信作の付け替え
  const mark = (key) => ({
    action: "favorite",
    memberId: "2026-bold-bear",
    works: [{ gameId: WORK.gameId, key, on: true }],
  });
  assert.equal(post(mark("b".repeat(64))).code, "key");
  assert.equal(post(mark(KEY)).ok, true);
  assert.equal(github.calls.at(-1).body.inputs.marks, `${WORK.gameId}:on`);
  // トークンは使い回す
  assert.equal(github.issued(), 1);
}

// 覚えていたトークンが使えなくなっていたら、もらい直してやり直す
{
  const { post, github } = startRelay();
  assert.equal(post(WORK).ok, true);
  github.revokeAll();
  assert.equal(post(WORK).ok, true);
  assert.equal(github.issued(), 2);
}

// リポジトリの場所を変えたら、前のトークンを使わない
{
  const { relay, properties } = startRelay();
  const before = relay.tokenCacheKey(relay.config());
  properties.GITHUB_REPO = "new-org/games";
  assert.notEqual(relay.tokenCacheKey(relay.config()), before);
}

// 秘密鍵の貼られ方が違っても読める
for (const [how, pem] of Object.entries({
  そのまま: PKCS1,
  改行がCRLF: PKCS1.replaceAll("\n", "\r\n"),
  改行が消えた: PKCS1.replaceAll("\n", ""),
  改行が空白になった: PKCS1.replaceAll("\n", " "),
  "改行が \\n の文字になった": PKCS1.replaceAll("\n", "\\n"),
  変換ずみの鍵: PKCS8,
})) {
  const { relay, log } = startRelay({ props: { GITHUB_APP_PRIVATE_KEY: pem } });
  relay.checkGitHub();
  assert.match(log.at(-1), /^OK/, how);
}

// checkGitHub は、書き込みを試したブランチを消し、作品の提出は動かさない
{
  const { relay, github } = startRelay();
  relay.checkGitHub();
  const writes = github.calls.filter(
    (c) => !c.name.startsWith("get ") && !c.name.endsWith("/access_tokens"),
  );
  assert.equal(writes.length, 3);
  const branch = writes[0].body.ref.replace("refs/heads/", "");
  assert.match(branch, /^inbox\/check-/);
  assert.equal(writes[1].body.branch, branch);
  assert.equal(writes[2].name, `delete /repos/${REPO}/git/refs/heads/${branch}`);
}
// checkGitHub は、設定の間違いごとに直し方を言う
const checkFails = (options, message) =>
  assert.throws(() => startRelay(options).relay.checkGitHub(), { message });
checkFails({ props: { GITHUB_APP_ID: "" } }, /入れてください/);
checkFails({ props: { GITHUB_APP_ID: "999" } }, /GITHUB_APP_ID か GITHUB_APP_PRIVATE_KEY/);
checkFails({ props: { GITHUB_APP_PRIVATE_KEY: "SHA256:abc" } }, /丸ごと貼って/);
checkFails({ props: { RELAY_SECRET: "" } }, /RELAY_SECRET/);
checkFails(
  { github: fakeGitHub({ [`get /repos/${REPO}/installation`]: [404, {}] }) },
  /インストールされていない/,
);
checkFails(
  { github: fakeGitHub({ "post /app/installations/77/access_tokens": [422, {}] }) },
  /権限が足りません/,
);

// 設定がないあいだ（前のトークンだけのときも）は、提出を受け付けない
{
  const { post, github } = startRelay({
    props: { GITHUB_APP_ID: "", GITHUB_APP_PRIVATE_KEY: "", GITHUB_TOKEN: "old" },
  });
  assert.equal(post(WORK).code, "setup");
  assert.equal(github.calls.length, 0);
}

// 途中で失敗したら、置いたブランチを消し、鍵も記録も残さない
for (const failing of [
  "put /contents/submission.json",
  "post /actions/workflows/submission.yml/dispatches",
]) {
  const github = fakeGitHub({ [failing.replace(" ", ` /repos/${REPO}`)]: [500, {}] });
  const { post, sheets } = startRelay({ github });
  assert.equal(post(WORK).code, "server");
  assert.match(github.calls.at(-1).name, /^delete .*\/git\/refs\/heads\/inbox\//);
  assert.equal(sheets["作品の鍵"].rows.length, 1);
  assert.equal(sheets["提出の記録"].rows.length, 1);
}

console.log("relay: ok");
