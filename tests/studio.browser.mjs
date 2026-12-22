// 制作ページを、本物のブラウザで動かして確かめる（npm run test:browser。先に npm run build）
//   ・素材を作品ごとに持っていた前の版のデータが、全作品で共有の形に移る
//   ・終わらないくり返しを止めて、行番号を出す
//   ・使う操作（controls）にない操作が効かず、3回押すと控えめに知らせる
//   ・全作品のバックアップを、別のブラウザで読み込む。しばらく保存していないとお知らせが出る
//   ・送ったフォームを、貼り付けて実行したときに空にする
//   ・サムネイル（名前・説明・色）を、手と専用の貼り付け欄で変える
//   ・追加 → この作品に取り込む → 割り当てのぶつかり → 外す → 削除 → ZIP で保存して読み込む
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright-core";

import { readZip } from "../apps/studio/zip.js";
import { findChrome } from "../scripts/find-chrome.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist", "site");
if (!existsSync(join(dist, "studio", "index.html"))) {
  console.error("dist/site がありません。先に npm run build を実行してください。");
  process.exit(1);
}
const executablePath = findChrome();
if (!executablePath) {
  console.error("Chrome が見つかりません（CHROME_PATH で場所を指定できます）");
  process.exit(1);
}

const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
const server = createServer((req, res) => {
  const path = join(dist, decodeURIComponent(new URL(req.url, "http://x").pathname));
  const file = path.endsWith("/") ? join(path, "index.html") : path;
  if (!file.startsWith(dist) || !existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

const catalog = JSON.parse(readFileSync(join(root, "library", "catalog.json"), "utf8"));
const [first, second, third] = catalog.assets.filter((a) => a.genre === "se");
const audio = (a) => readFileSync(join(root, "library", a.file));
const game = (title, id, body) =>
  `GG.defineGame({ api: 1, gameId: "${id}", meta: { title: "${title}", slug: "test", ver: 1, author: "2026-maple-otter" }, timeLimit: 30, setup(g) { ${body} } });`;
const oldAsset = (n, label, fallback, body = "AAAA") => ({
  name: `sound00${n}`,
  label,
  ext: "ogg",
  size: 3,
  dataUrl: `data:audio/ogg;base64,${body}`,
  genre: "se",
  fallback,
});
const seed = {
  projects: [
    {
      key: "p1",
      updatedAt: 2,
      gameId: "k7q2xm4p",
      code: game("作品いち", "k7q2xm4p", `this.s = ["${first.id}", "se-mine-1", "se-mine-7"];`),
      library: [first.id],
      assetSeq: { sound: 2 },
      assets: [oldAsset(1, "前の音", first.id), oldAsset(2, "前の枠", "se-mine-1", "BBBB")],
    },
    {
      key: "p2",
      updatedAt: 1,
      gameId: "m3q2xm4p",
      code: game("作品に", "m3q2xm4p", ""),
      library: [],
      assets: [oldAsset(1, "同じ音", "se-mine-1")],
    },
  ],
  settings: {
    "setting:memberId": "2026-maple-otter",
    "setting:studentId": "A26123",
    "setting:lastProject": "p1",
  },
};

const browser = await chromium.launch({ executablePath, args: ["--no-sandbox"] });
const context = await browser.newContext({
  viewport: { width: 1280, height: 800 },
  acceptDownloads: true,
});
// ゲームの枠に渡された素材を覚えておく
await context.addInitScript(() => {
  addEventListener("message", (e) => {
    if (e.data?.type === "run") window.testAssets = e.data.assets;
  });
});
const page = await context.newPage();
page.setDefaultTimeout(10000);
const pageErrors = [];
page.on("pageerror", (e) => pageErrors.push(e.message));
const dialogs = [];
page.on("dialog", (d) => {
  dialogs.push(d.message());
  d.accept();
});

/** ブラウザに保存されている中身 */
const readAll = (target) =>
  target.evaluate(async () => {
    const db = await new Promise((ok, ng) => {
      const r = indexedDB.open("gg-studio");
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ng(r.error);
    });
    const all = (name) =>
      new Promise((ok) => {
        const r = db.transaction(name).objectStore(name).getAll();
        r.onsuccess = () => ok(r.result);
      });
    const out = { projects: await all("projects"), own: await all("ownAssets") };
    db.close();
    return out;
  });
const stored = () => readAll(page);
const until = async (check, what) => {
  for (let i = 0; i < 50; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`時間切れ: ${what}`);
};
const ownOf = async (key) => {
  const { projects, own } = await stored();
  const label = new Map(own.map((a) => [a.id, a.label]));
  const p = projects.find((o) => o.key === key);
  return Object.fromEntries(Object.entries(p.own).map(([slot, id]) => [slot, label.get(id)]));
};
const expectOwn = async (key, expected) => {
  let now;
  await until(async () => {
    now = await ownOf(key);
    return (
      JSON.stringify(Object.entries(now).sort()) === JSON.stringify(Object.entries(expected).sort())
    );
  }, `${key} の割り当て`).catch(() => assert.deepEqual(now, expected));
};
const row = (label) =>
  page.locator('#own-list details[data-group="all"] li').filter({ hasText: label });
const assignRow = (id) => page.locator(`#assign-list li[data-id="${id}"]`);
const tabText = (key) => page.locator(`[data-assign-tab="${key}"]`);

try {
  // 前の版（version 4）のデータを入れてから開く
  await page.goto(`${base}/config.js`);
  await page.evaluate(async ({ projects, settings }) => {
    await new Promise((ok, ng) => {
      const r = indexedDB.open("gg-studio", 4);
      r.onupgradeneeded = () => {
        r.result.createObjectStore("drafts");
        r.result.createObjectStore("history", { keyPath: "seq", autoIncrement: true });
        r.result.createObjectStore("projects", { keyPath: "key" });
        r.result.createObjectStore("outbox", { keyPath: "fp" });
      };
      r.onerror = () => ng(r.error);
      r.onsuccess = () => {
        const tx = r.result.transaction(["projects", "drafts"], "readwrite");
        for (const p of projects) tx.objectStore("projects").put(p);
        for (const [k, v] of Object.entries(settings)) tx.objectStore("drafts").put(v, k);
        tx.oncomplete = () => {
          r.result.close();
          ok();
        };
      };
    });
  }, seed);
  await page.goto(`${base}/studio/`);
  await page.click('[data-tab="library"]');
  await page.click('[data-libmode="own"]');
  await page.click('[data-genre="se"]');

  // 引っ越し: 同じファイルは1つになり、割り当ては前と同じ
  await expectOwn("p1", { [first.id]: "前の音", "se-mine-1": "前の枠" });
  await expectOwn("p2", { "se-mine-1": "前の音" });
  assert.equal((await stored()).own.length, 2);
  assert.ok((await stored()).projects.every((p) => !p.assets));
  console.log("引っ越し: OK");

  // 追加しただけでは取り込まれない。フォルダと「すべて」の両方に出る
  await page.click("#own-add");
  await page.setInputFiles("#own-files", [
    { name: "ジャンプ.ogg", mimeType: "audio/ogg", buffer: audio(first) },
    { name: "爆発.ogg", mimeType: "audio/ogg", buffer: audio(second) },
  ]);
  await page.fill("#own-folder", "敵の音");
  await page.click("#own-dialog-ok");
  await row("爆発").waitFor();
  assert.equal(await page.locator('[data-group="folder:敵の音"] li').count(), 2);
  assert.equal(Object.keys(await ownOf("p1")).length, 2);
  if (process.env.SHOTS) {
    mkdirSync(process.env.SHOTS, { recursive: true });
    await page.screenshot({ path: join(process.env.SHOTS, "own.png") });
  }

  // 使用中のタブ: 取り込んだ素材と、コードにあるオリジナル素材の ID（割り当てなしも）
  await row("ジャンプ").getByText("この作品に取り込む").click();
  assert.equal(await tabText("unused").getAttribute("aria-selected"), "true");
  assert.ok(!(await page.isVisible(".new-slot")), "「新しいID」は閉じている");
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "assign.png") });
  assert.match(await tabText("used").innerText(), /使用中（3）/);
  await tabText("used").click();
  assert.match(await assignRow(first.id).innerText(), /いまは「前の音」が割り当て中/);
  assert.match(await assignRow("se-mine-7").innerText(), /割り当てなし/);
  await assignRow("se-mine-7").getByText("これにする").click();
  await expectOwn("p1", { [first.id]: "前の音", "se-mine-1": "前の枠", "se-mine-7": "ジャンプ" });

  // ぶつかったとき: もとの素材を別の空いている ID に変える（空いている ID だけ選べる）
  await row("爆発").getByText("この作品に取り込む").click();
  await tabText("used").click();
  await assignRow(first.id).getByText("これにする").click();
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "conflict.png") });
  await page.locator("#choice-buttons").getByText("別のID に変える").click();
  await page.locator("#assign-title").getByText("前の音").waitFor();
  assert.match(await tabText("used").innerText(), /使用中（0）/);
  await page.click("#assign-new summary");
  assert.equal(await page.getAttribute(".new-slot input", "placeholder"), "8");
  await page.fill(".new-slot input", "1");
  assert.ok(await page.isDisabled(".new-slot button"), "使っている ID は選べない");
  await page.fill(".new-slot input", "old");
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "new.png") });
  await page.click(".new-slot button");
  await expectOwn("p1", {
    [first.id]: "爆発",
    "se-mine-1": "前の枠",
    "se-mine-7": "ジャンプ",
    "se-mine-old": "前の音",
  });

  // 未使用のライブラリ素材に変える。もとの素材は外す（はじめの選択肢）
  await row("爆発").getByText("取り込み済み（変える）").click();
  await page.fill("#assign-search", third.id);
  await assignRow(third.id).getByText("これにする").click();
  await row("前の枠").getByText("取り込み済み（変える）").click();
  await tabText("used").click();
  await assignRow("se-mine-7").getByText("これにする").click();
  await page.locator("#choice-buttons button").first().click();
  await expectOwn("p1", { [third.id]: "爆発", "se-mine-7": "前の枠", "se-mine-old": "前の音" });
  assert.ok((await stored()).projects.find((p) => p.key === "p1").library.includes(third.id));
  await page.getByText("se-mine-1 の割り当てがなくなりました").first().waitFor();

  // やめる・Esc では何も変わらない。外すこともできる
  await row("ジャンプ").getByText("この作品に取り込む").click();
  await page.keyboard.press("Escape");
  await row("前の枠").getByText("取り込み済み（変える）").click();
  await page.click("#assign-remove");
  await expectOwn("p1", { [third.id]: "爆発", "se-mine-old": "前の音" });
  console.log("割り当て: OK");

  // ゲームに渡る素材（割り当てたファイルに差し替わる）と、AI に送る文章（付けた名前で伝わる）
  await page.click("#run");
  let sent;
  await until(async () => {
    const play = page.frames().find((f) => f !== page.mainFrame());
    sent = await play?.evaluate(() => window.testAssets).catch(() => null);
    return sent && sent["se-mine-old"];
  }, "ゲームへの受け渡し");
  const own = (await stored()).own;
  const fileOf = (label) => own.find((a) => a.label === label).dataUrl;
  assert.equal(sent["se-mine-old"], fileOf("前の音"));
  assert.equal(sent[third.id], fileOf("爆発"));
  assert.ok(sent[first.id] && sent[first.id] !== fileOf("前の音"), "外したら元の音に戻る");
  await page.click('[data-tab="prompt"]');
  const usable = await page.textContent("#usable-list");
  assert.match(usable, /オリジナル素材「爆発」で表示中/);
  assert.match(usable, /se-mine-7（割り当てなし）/);
  await page.locator("#purpose-list button", { hasText: "素材に関する依頼" }).click();
  const text = await page.textContent("#prompt-preview");
  assert.match(text, /- se-mine-old: 自分の素材「前の音」/);
  assert.ok(!text.includes("爆発"), "ライブラリの素材への割り当ては AI に伝えない");
  const auto = page.getByLabel("足りない素材は、AIがライブラリから選ぶ");
  assert.ok(await auto.isChecked());
  assert.match(text, /## 素材一覧（素材ライブラリ）/);
  await auto.uncheck();
  const only = await page.textContent("#prompt-preview");
  assert.ok(!only.includes("素材ライブラリ") && only.includes("- se-mine-old: "));
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "assets-off.png") });
  await auto.check();
  console.log("ゲームと送る文章: OK");

  // 名前とフォルダの変更は全作品で変わる。フォルダを消しても素材は残る
  await page.click('[data-tab="library"]');
  await row("前の音")
    .getByRole("button", { name: /名前やフォルダ/ })
    .click();
  await page.locator(".asset-opts input").first().fill("新しい名前");
  await page.locator(".asset-opts input").first().press("Enter");
  await expectOwn("p2", { "se-mine-1": "新しい名前" });
  await page.locator('[data-group="folder:敵の音"]').getByText("このフォルダを削除").click();
  await until(async () => (await stored()).own.every((a) => !a.folder), "フォルダの削除");
  assert.equal((await stored()).own.length, 4);

  // ZIP で保存して読み込む: 取り込んだ素材だけが入り、もうある素材は増えない
  // （今開いている作品を書き出す）
  await page.click('[data-tab="projects"]');
  await page
    .locator("#project-list li", { hasText: "作品いち" })
    .getByRole("button", { name: /^(開く|編集中)$/ })
    .click();
  await page.click('[data-tab="submit"]');
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "submit.png") });
  const waiting = page.waitForEvent("download");
  await page.click("#export-work");
  const zip = join(tmpdir(), `gg-studio-test-${process.pid}.zip`);
  await (await waiting).saveAs(zip);
  await page.setInputFiles("#import-zip", zip);
  await until(async () => (await stored()).projects.length === 3, "ZIP の読み込み");
  const imported = (await stored()).projects.find((p) => !["p1", "p2"].includes(p.key));
  assert.deepEqual(await ownOf(imported.key), { [third.id]: "爆発", "se-mine-old": "新しい名前" });
  assert.equal((await stored()).own.length, 4);

  // 削除: 使っている作品の名前を出し、どの作品からも外れる
  await page.click('[data-tab="library"]');
  dialogs.length = 0;
  const target = row("新しい名前");
  if (!(await target.locator(".asset-opts").count()))
    await target.getByRole("button", { name: /名前やフォルダ/ }).click();
  await target.getByText("削除", { exact: false }).last().click();
  await expectOwn("p2", {});
  await expectOwn("p1", { [third.id]: "爆発" });
  await expectOwn(imported.key, { [third.id]: "爆発" });
  assert.match(dialogs[0], /作品いち[^]*作品に/);

  // スプライトシート: 追加するときにコマを選ぶ
  const sheet = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 64;
    c.height = 32;
    const x = c.getContext("2d");
    x.fillStyle = "red";
    x.fillRect(2, 2, 28, 28);
    x.fillStyle = "blue";
    x.fillRect(34, 2, 28, 28);
    return c.toDataURL("image/png").split(",")[1];
  });
  await page.click('[data-genre="icon"]');
  await page.click("#own-add");
  await page.setInputFiles("#own-files", {
    name: "敵.png",
    mimeType: "image/png",
    buffer: Buffer.from(sheet, "base64"),
  });
  await page.click("#own-dialog-ok");
  await page.locator("#sheet-info").getByText("コマ。").waitFor();
  await page.click("#sheet-ok");
  await row("敵").waitFor();
  const icon = (await stored()).own.find((a) => a.label === "敵");
  const size = await page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    return [img.width, img.height];
  }, icon.dataUrl);
  assert.ok(size[0] <= 32, `1コマだけになる（${size}）`);
  await row("敵").getByText("この作品に取り込む").click();
  await page.locator(".new-slot").waitFor(); // アイコンはライブラリにないので「新しいID」が開いている
  await page.click(".new-slot button");
  await expectOwn(imported.key, { [third.id]: "爆発", "icon-mine-1": "敵" });

  console.log("追加・ZIP・削除・スプライトシート: OK");

  // 全作品のバックアップ: 別のブラウザ（まっさらな状態）で読み込むと、同じ中身になる
  await page.waitForTimeout(500); // 保存を待つ
  await page.click('[data-tab="submit"]');
  await page.locator("#backup-info").getByText("まだ保存していません").waitFor();
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "backup.png") });
  const downloading = page.waitForEvent("download");
  await page.click("#backup-all");
  await (await downloading).saveAs(zip);
  await page.locator("#backup-info").getByText("前に保存した日").waitFor();
  const before = await stored();
  for (const f of await readZip(readFileSync(zip)))
    assert.ok(!Buffer.from(f.data).includes("A26123"), `学籍番号は入らない（${f.name}）`);

  const other = await (
    await browser.newContext({ viewport: { width: 1280, height: 800 } })
  ).newPage();
  other.on("pageerror", (e) => pageErrors.push(e.message));
  const messages = [];
  other.on("dialog", async (d) => {
    const text = d.message();
    await d.accept().catch(() => {}); // たまに「もう閉じている」と返る。閉じていなければ、次の手順で止まる
    messages.push(text); // 閉じてから次に進む
  });
  await other.goto(`${base}/studio/`);
  await other.click("#student-dialog-later");
  await other.setInputFiles("#import-zip", zip);
  await until(() => messages.length === 1, "全作品の読み込み");
  assert.match(messages[0], /足した作品: 3/);
  const after = await readAll(other);
  const byKey = (list) => Object.fromEntries(list.map((p) => [p.key, p]));
  const plain = (v) => JSON.parse(JSON.stringify(v));
  for (const [key, p] of Object.entries(byKey(before.projects))) {
    const q = byKey(after.projects)[key];
    assert.equal(q.code, p.code);
    assert.deepEqual(plain(q.own), plain(p.own));
  }
  assert.deepEqual(
    after.own.map((a) => [a.id, a.label, a.dataUrl]).sort(),
    before.own.map((a) => [a.id, a.label, a.dataUrl]).sort(),
  );
  if (process.env.SHOTS) await other.screenshot({ path: join(process.env.SHOTS, "restored.png") });

  // もう一度読み込んでも増えない
  await other.setInputFiles("#import-zip", zip);
  await until(() => messages.length === 2, "2回目の読み込み");
  assert.match(messages[1], /そのままの作品: 3/);
  assert.equal((await readAll(other)).projects.length, 3);

  // しばらく保存していないと、お知らせが出る。「あとで」で消え、開き直しても出ない
  await other.evaluate(async () => {
    const db = await new Promise((ok) => {
      const q = indexedDB.open("gg-studio");
      q.onsuccess = () => ok(q.result);
    });
    const tx = db.transaction("history", "readwrite");
    for (let i = 0; i < 10; i++)
      tx.objectStore("history").add({
        gameId: "p1",
        ver: 1,
        code: `// ${i}`,
        savedAt: Date.now() + i,
      });
    await new Promise((ok) => (tx.oncomplete = ok));
    db.close();
  });
  await other.reload();
  await other.locator("#backup-remind").getByText("回分あります").waitFor();
  if (process.env.SHOTS) await other.screenshot({ path: join(process.env.SHOTS, "remind.png") });
  await other.click("#student-dialog-later");
  await other.click("#remind-later");
  await other.locator("#backup-remind").waitFor({ state: "hidden" });
  await other.reload();
  await other.locator("#project-list li").first().waitFor();
  assert.ok(!(await other.isVisible("#backup-remind")));

  console.log("全作品のバックアップ: OK");

  // 終わらないくり返し: 途中で起きても、止めて行番号を出す
  const frameOf = () => page.frames().find((f) => f.url().includes("play.html"));
  const pasteCode = async (code) => {
    await page.click("#paste-run");
    await page.locator("#paste-box").waitFor();
    await page.evaluate((text) => {
      const data = new DataTransfer();
      data.setData("text", text);
      document
        .getElementById("paste-box")
        .dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, cancelable: true }));
    }, code);
  };
  const play = async (body) => {
    await page.click('[data-tab="projects"]');
    await page.click("#new-project");
    await pasteCode(
      `GG.defineGame({ api: 1, meta: { title: "くり返し", author: "a" }, timeLimit: 30,\n${body}\n});`,
    );
    await page.locator("#play-status").getByText("を実行中").waitFor();
    // タイトルから始める。遅い環境では、「実行中」になってもタイトルがまだ出ていないことがあるので、出てから押す
    const phase = () => frameOf().evaluate(() => window.GG?.snapshot()?.phase ?? "loading");
    await until(async () => (await phase()) !== "loading", "タイトルが出る");
    await until(async () => {
      if ((await phase()) !== "title") return true;
      await page.locator("#stage iframe").click();
      return false;
    }, "ゲームが始まる");
  };
  /** 止めた行に、そのくり返しがあるか */
  const loopedAt = async (text) => {
    const lead = page.locator("#error-lead").getByText("くり返しが終わらない");
    await lead.waitFor({ timeout: 25000 });
    const line = Number(/(\d+) 行目/.exec(await lead.innerText())[1]);
    const code = await page.inputValue("#code");
    assert.ok(code.split("\n")[line - 1].includes(text), `${line} 行目: ${code}`);
  };
  await play("update(g) {\n if (g.time > 0.5) {\n while (true) {} } }");
  await loopedAt("while (true)");
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "loop.png") });
  // ゲーム画面は固まらず、エラーの画面が出ている
  await frameOf().locator('[role="alert"]').waitFor();
  // AI に送る文章では、行番号のかわりにコードの行で場所を伝える（AI は meta を知らないので番号がずれる）
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.click("#copy-error");
  const loopAsk = await page.evaluate(() => navigator.clipboard.readText());
  await context.clearPermissions();
  assert.match(loopAsk, /エラー: while のくり返しが/);
  assert.match(loopAsk, /\n→ +while \(true\)/);
  assert.ok(!/\d+ 行目|meta|author/.test(loopAsk), loopAsk);
  // 物を増やし続ける・catch で受け止める くり返しも止まる
  await play(
    "setup(g) { this.a = []; for (;;) { try { while (this.a.push({})) { this.b = 1; } } catch (e) { this.e = e; } } }",
  );
  await loopedAt("this.a.push");
  await frameOf().locator('[role="alert"]').waitFor();
  // 毎コマ重いだけのくり返しは止めない（合わせると2秒をこえても、1コマごとに数え直す）
  await play(
    "update(g) { const t = performance.now(); while (performance.now() - t < 60) {} this.n = (this.n || 0) + 1; if (this.n === 60) window.testDone = true; }",
  );
  await frameOf().waitForFunction(() => window.testDone, null, { timeout: 40000 });
  assert.ok(!(await page.isVisible("#error-box")));

  assert.deepEqual(pageErrors, []);
  console.log("終わらないくり返し: OK");

  // 使う操作（controls）にない操作は効かない。3回押したら、控えめに知らせる
  const seen = `(window.testSeen ||= { x: new Set() }); const p = g.input.pointer; window.testSeen.x.add(p.x);
    for (const k of ["up", "space", "shift"]) if (g.input.isDown(k)) window.testSeen[k] = true; if (p.isDown || p.pressed) window.testSeen.mouse = true;`;
  const press = async (key, n) => {
    for (let i = 0; i < n; i++) {
      await page.keyboard.press(key, { delay: 300 }); // 描画の遅い環境でも、1コマより長く押す
      await page.waitForTimeout(200);
    }
  };
  await play(`controls: "move", update(g) { ${seen} }`);
  await frameOf().waitForFunction(() => window.testSeen);
  assert.equal(await page.innerText("#keys"), "操作: 移動（矢印・WASD）");
  await press("ArrowUp", 4);
  await press("Space", 2);
  await page.locator("#stage iframe").click();
  assert.ok(await page.isHidden("#input-hint")); // 1〜2回の押しまちがいでは出さない
  await press("Space", 1);
  await page.locator("#input-hint").waitFor();
  assert.deepEqual(
    await frameOf().evaluate(() => {
      const { x, ...keys } = window.testSeen;
      return [[...x], keys];
    }),
    [[640], { up: true }],
  );
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "input-hint.png") });
  await page.click("#input-hint");
  assert.match(await page.innerText("#input-title"), /スペースは、この作品では効きません/);
  assert.match(await page.innerText("#input-reason"), /コードの中ではスペースも使おうとしています/);
  if (process.env.SHOTS)
    await page.screenshot({ path: join(process.env.SHOTS, "input-dialog.png") });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.click("#input-copy");
  await page.locator("#input-dialog").waitFor({ state: "hidden" });
  const asked = await page.evaluate(() => navigator.clipboard.readText());
  await context.clearPermissions(); // このあとは、また貼り付け欄から貼る
  assert.match(asked, /controls が "move" なので/);
  assert.match(asked, /controls を "move-space" に変えて/);

  // コードが使っていない操作なら、問題ではないと伝える
  await play('controls: "mouse", update(g) { window.testDone = g.input.pointer.x; }');
  await frameOf().waitForFunction(() => window.testDone !== undefined);
  assert.ok(await page.isHidden("#input-hint")); // 動かし直すと消える
  await press("Shift", 3);
  await page.click("#input-hint");
  assert.match(await page.innerText("#input-reason"), /問題ではありません/);
  await page.click("#input-close");
  assert.deepEqual(pageErrors, []);
  console.log("効かない操作のお知らせ: OK");

  // マウスとキーの両方を使う作品には、最初の1回だけ知らせる
  assert.ok(await page.isHidden("#both-box")); // マウスだけの作品では出ない
  await play('controls: "move-mouse", update() {}');
  await page.locator("#both-box").waitFor();
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "both.png") });
  await page.click("#both-ok");
  assert.ok(await page.isHidden("#both-box"));
  await until(async () => (await stored()).projects.some((p) => p.toldBoth), "覚える");
  await page.click("#run");
  await page.locator("#play-status").getByText("を実行中").waitFor();
  assert.ok(await page.isHidden("#both-box"));
  assert.deepEqual(pageErrors, []);
  console.log("マウスとキーの両方を使うお知らせ: OK");

  // フォームのクリア
  const formGame = (n) =>
    `GG.defineGame({ api: 1, meta: { title: "フォーム", author: "a" }, timeLimit: 30, setup() { this.n = ${n}; } });`;
  const purpose = (id) => page.click(`[data-purpose="${id}"]`);
  /** コードが入って、動き出すまで待つ（動き出すとゲーム画面にフォーカスが移るので、入力はそのあと） */
  const placedVer = async (n) => {
    const placed = async () => (await page.inputValue("#code")).includes(`this.n = ${n}`);
    await until(placed, `貼り付け ${n}`);
    await page.locator("#play-status").getByText("を実行中").waitFor();
  };
  // 新しく作る: 作品ができたら空になる（自動で消す設定が切でも）
  await page.click('[data-tab="prompt"]');
  await page.uncheck("#auto-clear");
  await page.click('[data-tab="projects"]');
  await page.click("#new-project");
  await page.fill("#pf-new-idea", "ねこのゲーム");
  await page.click("#copy-prompt");
  await pasteCode("コードではない文章");
  await page.locator("#choice-buttons button").click();
  assert.equal(await page.inputValue("#pf-new-idea"), "ねこのゲーム"); // 作品ができなければ残る
  await pasteCode(formGame(1));
  await placedVer(1);
  await page.locator("#pf-assets-usage").waitFor();
  await purpose("new");
  assert.equal(await page.inputValue("#pf-new-idea"), "");
  // 切なら、送ったフォームも残る
  await purpose("bug");
  await page.fill("#pf-bug-problem", "体力が減る");
  await page.fill("#pf-bug-expect", "減らない");
  await page.click("#copy-prompt");
  await pasteCode(formGame(2));
  await placedVer(2);
  assert.equal(await page.inputValue("#pf-bug-problem"), "体力が減る");
  // 入なら消える。コピーしたあとに書きかえた欄と、コピーしていない状況は残る
  await page.check("#auto-clear");
  await purpose("newai");
  await page.fill("#pf-newai-wish", "ボスを足す");
  await purpose("bug");
  await page.click("#copy-prompt");
  await page.fill("#pf-bug-expect", "書きかけ");
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "form.png") });
  // 答えを待つあいだに再読み込みしても、消す対象を覚えている
  await until(async () => /保存しました/.test(await page.innerText("#save-status")), "保存");
  await page.reload();
  await page.locator("#play-status").getByText("を実行中").waitFor();
  await page.click('[data-tab="prompt"]');
  assert.equal(await page.inputValue("#pf-bug-problem"), "体力が減る");
  await pasteCode(formGame(3));
  await placedVer(3);
  await until(async () => (await page.inputValue("#pf-bug-problem")) === "", "自動で消える");
  assert.equal(await page.inputValue("#pf-bug-expect"), "書きかけ");
  await purpose("newai");
  assert.equal(await page.inputValue("#pf-newai-wish"), "ボスを足す");
  // ボタン: 今のフォームの文章を全部消す。チェックボックスの設定は残す
  await page.click("#clear-form");
  assert.equal(await page.inputValue("#pf-newai-wish"), "");
  assert.ok(await page.isDisabled("#clear-form"));
  await purpose("assets");
  await page.uncheck("#pf-assets-auto");
  // 補足は、ⓘ を押したときだけ出る
  const tip = page.locator("#purpose-form .info");
  assert.equal(await tip.locator(".info-body").isVisible(), false);
  await tip.locator("summary").click();
  assert.match(await tip.locator(".info-body").innerText(), /「取り込んだ素材」だけ/);
  assert.ok(!(await page.isChecked("#pf-assets-auto"))); // ⓘ を押してもチェックは変わらない
  await page.fill("#pf-assets-usage", "音を鳴らす");
  if (process.env.SHOTS)
    await page.screenshot({ path: join(process.env.SHOTS, "assets-form.png") });
  await page.click("#clear-form");
  assert.equal(await page.inputValue("#pf-assets-usage"), "");
  assert.ok(!(await page.isChecked("#pf-assets-auto")));
  await purpose("bug");
  assert.equal(await page.inputValue("#pf-bug-expect"), "書きかけ");
  assert.deepEqual(pageErrors, []);
  console.log("フォームのクリア: OK");

  // サムネイル: はじめのコードの #GG-SETUP から名前と色が入り、AI に送る文章には出ない
  const thumbPaste = (text) =>
    page.evaluate((t) => {
      const data = new DataTransfer();
      data.setData("text", t);
      document
        .getElementById("thumb-paste")
        .dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, cancelable: true }));
    }, text);
  const codeHas = (text) =>
    until(async () => (await page.inputValue("#code")).includes(text), `コードに ${text}`);
  const setup =
    "/* #GG-NOTES\n変更点: timeLimit: 60 を 30 に変えた\n*/\n/* #GG-SETUP\ntitle: ねこの魚キャッチ\nslug: cat-fish\ncolorTop: #1e6f9f\ncolorBottom: #0b2545\n*/\n";
  const thumbGame = (n, extra = "") =>
    `GG.defineGame({\n  api: 1,\n${extra}  controls: "move",\n  timeLimit: 30,\n\n  setup() {\n    this.n = ${n};\n  },\n});`;
  await page.click('[data-tab="projects"]');
  await page.click("#new-project");
  await page.click('[data-view="thumb"]');
  assert.ok(await page.isVisible("#thumb-empty"));
  assert.ok(await page.isHidden("#thumb-form"));
  await pasteCode(setup + thumbGame(1));
  await placedVer(1);
  const first1 = await page.inputValue("#code");
  assert.ok(!first1.includes("#GG-SETUP"));
  for (const t of [
    'title: "ねこの魚キャッチ"',
    'slug: "cat-fish"',
    'colorTop: "#1e6f9f"',
    'author: "2026-maple-otter"',
  ])
    assert.ok(first1.includes(t), t);
  await page.click('[data-view="thumb"]');
  assert.equal(await page.inputValue("#game-title"), "ねこの魚キャッチ");
  assert.equal(await page.inputValue("#game-bottom"), "#0b2545");
  assert.equal(await page.inputValue("#game-how"), "");
  assert.equal(await page.innerText("#thumb-show-time"), "制限時間 30秒"); // メモの timeLimit は見ない
  await page.click('[data-tab="submit"]');
  assert.match(await page.innerText("#checks"), /説明が空です/);

  // 手で直すとコードに入り、版は増えない。次に AI のコードを貼っても戻らない
  await page.fill("#game-title", "ねこのおさかな大作戦");
  await page.fill("#game-how", "← → で動かして、落ちてくる魚を集めよう");
  await page.locator("#game-how").blur();
  await codeHas('howToPlay: "← → で動かして、落ちてくる魚を集めよう"');
  await codeHas("ver: 1,");
  assert.match(await page.innerText("#checks"), /落ちてくる魚を集めよう」（使う操作: 移動/);
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "thumb.png") });
  // ゲームに戻ると、新しいタイトル画面から動かし直す
  await page.click('[data-view="game"]');
  await page.locator("#play-status").getByText("「ねこのおさかな大作戦」を実行中").waitFor();
  if (process.env.SHOTS) {
    await page.waitForTimeout(1500);
    await page.screenshot({ path: join(process.env.SHOTS, "thumb-game.png") });
  }
  await pasteCode(thumbGame(2, '  meta: { title: "AIの名前", howToPlay: "AIの説明" },\n'));
  await placedVer(2);
  await codeHas('title: "ねこのおさかな大作戦"');
  await codeHas('howToPlay: "← → で動かして、落ちてくる魚を集めよう"');
  await codeHas("ver: 2,");
  // 名前だけが違うコードを貼り直しても、版は増えない
  await pasteCode(thumbGame(2));
  await page.locator("#play-status").getByText("を実行中").waitFor();
  await codeHas("ver: 2,");

  // 専用の修正依頼と貼り付け欄: ゲームのコードと依頼文そのものは受け付けない
  await page.click('[data-view="thumb"]');
  const kept = await page.inputValue("#code");
  await page.fill("#thumb-wish", "もっと明るく");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.click("#thumb-copy");
  const thumbAsk = await page.evaluate(() => navigator.clipboard.readText());
  await context.clearPermissions();
  assert.match(thumbAsk, /もっと明るく/);
  for (const [text, reason] of [
    [thumbAsk, /AI に送る文章/],
    [thumbGame(3), /ゲームのコードです/],
    ["こんにちは", /見つかりませんでした/],
  ]) {
    await thumbPaste(text);
    assert.match(await page.innerText("#choice-message"), reason);
    await page.locator("#choice-buttons button").click();
  }
  assert.equal(await page.inputValue("#code"), kept);
  await thumbPaste(
    "```text\n#GG-SETUP\ntitle: おさかなパラダイス\ncolorTop: #ff9f43\ncolorBottom: #ee5253\n```",
  );
  await codeHas('title: "おさかなパラダイス"');
  await codeHas('colorTop: "#ff9f43"');
  assert.equal(await page.inputValue("#game-title"), "おさかなパラダイス");
  if (process.env.SHOTS)
    await page.screenshot({ path: join(process.env.SHOTS, "thumb-ai.png"), fullPage: true });
  await page.click("#thumb-undo");
  await codeHas('title: "ねこのおさかな大作戦"');
  assert.equal(await page.inputValue("#code"), kept);

  // 「貼り付けて実行」に貼ったら、サムネイルのタブへ案内する
  await pasteCode("#GG-SETUP\ntitle: x");
  assert.match(await page.innerText("#choice-message"), /サムネイル/);
  await page.locator("#choice-buttons button").click();
  assert.equal(await page.inputValue("#code"), kept);

  // AI が名前を書かなくても動く。あとの版で名前が来たら入る
  await page.click('[data-tab="projects"]');
  await page.click("#new-project");
  await pasteCode(thumbGame(5));
  await page.locator("#play-status").getByText("「名前のないゲーム」を実行中").waitFor();
  await pasteCode(setup + thumbGame(6));
  await page.locator("#play-status").getByText("「ねこの魚キャッチ」を実行中").waitFor();
  await codeHas('slug: "cat-fish"');
  assert.deepEqual(pageErrors, []);
  console.log("サムネイル: OK");
} catch (err) {
  await page.screenshot({ path: join(tmpdir(), "gg-studio-fail.png") }).catch(() => {});
  console.error(`画面: ${join(tmpdir(), "gg-studio-fail.png")}`, pageErrors, dialogs);
  throw err;
} finally {
  await browser.close();
  server.close();
}
