// 制作ページを、本物のブラウザで動かして確かめる（npm run test:browser。先に npm run build）
//   ・前の形の ID のオリジナル素材に、コードに書ける ID が付く
//   ・終わらないくり返しを止めて、行番号を出す
//   ・使う操作（controls）にない操作が効かず、3回押すと控えめに知らせる
//   ・全作品のバックアップを、別のブラウザで読み込む。しばらく保存していないとお知らせが出る
//   ・送ったフォームを、貼り付けて実行したときに空にする
//   ・サムネイル（名前・説明・色）を、手と専用の貼り付け欄で変える
//   ・オリジナル素材: 追加 → 取り込む → AI のコード → 代わりの素材を手で変える → 古いコードを止める → 置きかえ → ZIP → 削除
//   ・ファイルがないオリジナル素材は、代わりの素材になる（エンジン）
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
const oldAsset = (id, label, body) => ({
  id,
  label,
  ext: "ogg",
  size: 3,
  dataUrl: `data:audio/ogg;base64,${body}`,
  genre: "se",
  folder: "",
  addedAt: 1,
});
const seed = {
  projects: [
    {
      key: "p1",
      updatedAt: 2,
      gameId: "k7q2xm4p",
      code: game("作品いち", "k7q2xm4p", `g.sound.play("coin"); this.s = "${first.id}";`),
      library: [first.id],
      own: { [first.id]: "oaaa" },
    },
    {
      key: "p2",
      updatedAt: 1,
      gameId: "m3q2xm4p",
      code: game("作品に", "m3q2xm4p", ""),
      library: [],
    },
  ],
  own: [oldAsset("oaaa", "前の音", "AAAA"), oldAsset("obbb", "前の枠", "BBBB")],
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
const work = async (key) => (await stored()).projects.find((p) => p.key === key);
const idOf = async (label) => (await stored()).own.find((a) => a.label === label)?.id;
const row = (label) =>
  page.locator('#own-list details[data-group="all"] li').filter({ hasText: label });
const assignRow = (id) => page.locator(`#assign-list li[data-id="${id}"]`);
const tabText = (key) => page.locator(`[data-assign-tab="${key}"]`);

try {
  // 前の形のデータを入れてから開く
  await page.goto(`${base}/config.js`);
  await page.evaluate(async ({ projects, own, settings }) => {
    await new Promise((ok, ng) => {
      const r = indexedDB.open("gg-studio", 5);
      r.onupgradeneeded = () => {
        r.result.createObjectStore("drafts");
        r.result.createObjectStore("history", { keyPath: "seq", autoIncrement: true });
        r.result.createObjectStore("projects", { keyPath: "key" });
        r.result.createObjectStore("outbox", { keyPath: "fp" });
        r.result.createObjectStore("ownAssets", { keyPath: "id" });
      };
      r.onerror = () => ng(r.error);
      r.onsuccess = () => {
        const tx = r.result.transaction(["projects", "drafts", "ownAssets"], "readwrite");
        for (const p of projects) tx.objectStore("projects").put(p);
        for (const a of own) tx.objectStore("ownAssets").put(a);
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
  const copied = async (selector) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.click(selector);
    let text = "";
    await until(async () => {
      text = await page.evaluate(() => navigator.clipboard.readText());
      return Boolean(text);
    }, "コピー");
    await context.clearPermissions();
    return text;
  };
  const codeNow = () => page.inputValue("#code");
  const codeIs = (text) => until(async () => (await codeNow()).includes(text), `コードに ${text}`);
  const openLibrary = () => page.click('[data-tab="library"]');
  const openPurpose = async (id) => {
    await page.click('[data-tab="prompt"]');
    await page.click(`[data-purpose="${id}"]`);
  };

  // 前の形の ID は、コードに書ける ID になる
  await until(async () => (await idOf("前の音")) === "se-mine-oaaa", "ID を付け直す");
  assert.equal(await idOf("前の枠"), "se-mine-obbb");
  assert.equal((await stored()).own.length, 2);
  console.log("前の形の ID: OK");

  // 追加しただけでは取り込まれない。ID はここで決まる。フォルダと「すべて」の両方に出る
  await page.click("#own-add");
  await page.setInputFiles("#own-files", [
    { name: "ジャンプ.ogg", mimeType: "audio/ogg", buffer: audio(first) },
    { name: "爆発.ogg", mimeType: "audio/ogg", buffer: audio(second) },
  ]);
  await page.fill("#own-folder", "敵の音");
  await page.click("#own-dialog-ok");
  await row("爆発").waitFor();
  assert.equal(await page.locator('[data-group="folder:敵の音"] li').count(), 2);
  const jump = await idOf("ジャンプ");
  const boom = await idOf("爆発");
  assert.match(jump, /^se-mine-[a-z2-9]{6}$/);
  assert.notEqual(jump, boom);
  assert.ok((await row("ジャンプ").innerText()).includes(jump));
  assert.equal(await row("ジャンプ").getByText("代わりの素材を選ぶ").count(), 0);

  // 取り込みはためておくだけ。確定するまで、コードも依頼文も変わらない
  const bar = page.locator("#asset-pending");
  const leave = (label) => page.locator("#choice-buttons button").getByText(label).click();
  const start = await codeNow();
  assert.ok(await bar.isHidden());
  await row("ジャンプ").getByText("この作品に取り込む").click();
  assert.match(await row("ジャンプ").innerText(), /提出すると: 鳴らない/);
  assert.match(await bar.innerText(), /変更 1 件/);
  assert.equal(await codeNow(), start);
  // もう一度押すと元に戻り、変更はなくなる
  await row("ジャンプ").getByText("取り込み済み（外す）").click();
  assert.ok(await bar.isHidden());
  await row("ジャンプ").getByText("この作品に取り込む").click();
  await page.click("#asset-discard");
  assert.ok(await bar.isHidden());
  assert.equal(await row("ジャンプ").getByText("代わりの素材を選ぶ").count(), 0);

  // 画面を離れようとすると聞く。素材エディタの中の移動では聞かない
  await row("ジャンプ").getByText("この作品に取り込む").click();
  await page.click('[data-libmode="library"]');
  await page.click('[data-genre="bgm"]');
  await page.click('[data-genre="se"]');
  await page.click('[data-libmode="own"]');
  assert.match(await bar.innerText(), /変更 1 件/);
  await page.click('[data-tab="prompt"]');
  await page.locator("#choice-message").getByText("「ジャンプ」: 取り込む").waitFor();
  if (process.env.SHOTS) {
    mkdirSync(process.env.SHOTS, { recursive: true });
    await page.screenshot({ path: join(process.env.SHOTS, "leave.png") });
  }
  await leave("戻る");
  assert.ok(await page.isVisible("#own-view"));
  await page.click("#paste-run");
  await leave("戻る");
  assert.ok(await page.isHidden("#paste-box"));
  await page.click('[data-tab="projects"]');
  await leave("変更を捨てる");
  assert.ok(await page.isHidden("#own-view"));
  assert.equal(await codeNow(), start);
  await openLibrary();
  assert.ok(await bar.isHidden());
  // ページを閉じるときは、ブラウザの確認が出る
  await row("ジャンプ").getByText("この作品に取り込む").click();
  const closing = () =>
    page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })));
  assert.ok(await closing());

  // 確定すると、代わりがなくても standIns に入り、番号が1つ上がる。使う場面も伝える
  await row("ジャンプ").getByLabel("ジャンプ を使う場面").fill("ジャンプしたとき");
  assert.match(await bar.innerText(), /変更 1 件/);
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "pending.png") });
  const firstAsk = await copied("#asset-commit");
  assert.match(firstAsk, new RegExp(`assetVer: 2,\n {2}standIns: \\{\n {4}"${jump}": null,`));
  assert.ok(firstAsk.includes(`新しく使う: "${jump}"（自分の素材「ジャンプ」）`));
  assert.ok(firstAsk.includes("次の場面で使う: ジャンプしたとき") && firstAsk.includes("全文を"));
  assert.ok((await codeNow()).includes(`"${jump}": null`));
  assert.ok((await codeNow()).includes("assetVer: 2,"));
  assert.ok((await bar.isHidden()) && !(await closing()));
  await until(async () => (await work("p1")).code.includes(jump), "取り込みの保存");

  // 「素材に関する依頼」には、名前と ID、今の割り当て、まだ終わっていない頼みごとが入る
  await openPurpose("assets");
  const ask1 = await page.textContent("#prompt-preview");
  assert.ok(ask1.includes(`- ${jump}: 自分の素材「ジャンプ」`));
  assert.ok(ask1.includes("次の場面で使う: ジャンプしたとき"));
  assert.ok(!ask1.includes("爆発」"), "取り込んでいない素材は伝えない");
  const auto = page.getByLabel("足りない素材は、AIがライブラリから選ぶ");
  assert.match(ask1, /## 素材一覧（素材ライブラリ）/);
  await auto.uncheck();
  const only = await page.textContent("#prompt-preview");
  assert.ok(!only.includes("## 素材一覧（素材ライブラリ）") && only.includes(`- ${jump}: `));
  await auto.check();

  // AI のコード: ID を直接書き、代わりの素材も書いてある
  const aiGame = (n, head) =>
    `GG.defineGame({\n  api: 1,\n  gameId: "k7q2xm4p",\n${head}  timeLimit: 30,\n  setup(g) {\n    this.n = ${n};\n    g.sound.play("${jump}");\n    g.sound.play("coin");\n  },\n});`;
  const heads = (ver, to) => `  assetVer: ${ver},\n  standIns: { "${jump}": "${to}" },\n`;
  await pasteCode(aiGame(1, heads(2, second.id)));
  await codeIs("this.n = 1");
  let sent;
  await until(async () => {
    const play = page.frames().find((f) => f !== page.mainFrame());
    sent = await play?.evaluate(() => window.testAssets).catch(() => null);
    return sent?.[jump];
  }, "ゲームへの受け渡し");
  const fileOf = async (label) => (await stored()).own.find((a) => a.label === label).dataUrl;
  assert.equal(sent[jump], await fileOf("ジャンプ"));
  assert.ok(sent[second.id], "代わりの素材も渡る");
  assert.ok(!sent[boom]);
  await openPurpose("assets");
  assert.ok(!(await page.textContent("#prompt-preview")).includes("ジャンプしたとき"), "終わった");
  console.log("取り込みと AI のコード: OK");

  // 代わりの素材を手で変える: 確定するとコードに入り、番号が上がる。ver は上がらない
  await openLibrary();
  assert.ok(await row("ジャンプ").getByRole("button", { name: "使用中" }).isDisabled());
  assert.ok((await row("ジャンプ").innerText()).includes(`提出すると: 「${second.name}」になる`));
  const verNow = /ver: (\d+)/.exec(await codeNow())[1];
  await row("ジャンプ").getByText("代わりの素材を選ぶ").click();
  await page.keyboard.press("Escape");
  assert.ok(await bar.isHidden(), "やめると何も変わらない");
  await row("ジャンプ").getByText("代わりの素材を選ぶ").click();
  await page.fill("#assign-search", third.id);
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "stand-in.png") });
  await assignRow(third.id).getByText("これにする").click();
  assert.ok((await row("ジャンプ").innerText()).includes(`提出すると: 「${third.name}」になる`));
  assert.ok((await codeNow()).includes("assetVer: 2,"), "確定するまで変わらない");
  assert.match(await copied("#asset-commit"), /「わかりました」とだけ/);
  await codeIs(`"${jump}": "${third.id}"`);
  assert.ok((await codeNow()).includes("assetVer: 3,"));
  assert.equal(/ver: (\d+)/.exec(await codeNow())[1], verNow);
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "own.png") });

  // 画面の下のお知らせは溜まらない。押すと消える
  assert.deepEqual(await page.locator(".toast").allInnerTexts(), [
    "確定して、文章をコピーしました。AI に送ってください",
  ]);
  await page.locator(".toast").click();
  assert.equal(await page.locator(".toast").count(), 0);

  // まだ伝わっていないお知らせ: 割り当てが入らない依頼のときだけ出る
  await openPurpose("bug");
  assert.ok(await page.isVisible("#asset-notice"));
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "notice.png") });
  await openPurpose("assets");
  assert.ok(await page.isHidden("#asset-notice"));

  // 番号が古い・新しい・書いていないコードは、全体を入れずに止める
  const locked = await codeNow();
  for (const head of [heads(2, second.id), heads(4, second.id), ""]) {
    await pasteCode(aiGame(2, head));
    await page.locator("#choice-message").getByText("AI に伝わっていません").waitFor();
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "blocked.png") });
    if (head) await page.locator("#choice-buttons button").last().click();
    assert.equal(await codeNow(), locked);
  }
  const sync = await copied("#choice-buttons button.primary");
  assert.match(sync, /assetVer: 3,/);
  assert.ok(sync.includes(`"${jump}": "${third.id}"`) && /もう一度出してください/.test(sync));
  await openPurpose("bug");
  assert.ok(await page.isHidden("#asset-notice"), "文章をコピーしたら消える");
  // 直ったコードは入る。同じ番号なら、AI が変えた割り当てを使う
  await pasteCode(aiGame(3, heads(3, "coin")));
  await codeIs("this.n = 3");
  assert.ok((await codeNow()).includes(`"${jump}": "coin"`));
  assert.ok((await codeNow()).includes("assetVer: 3,"));

  // 先に伝える文章もある。内蔵の音も選べて、代わりをなくすこともできる
  await openLibrary();
  assert.match(await row("ジャンプ").innerText(), /「コイン」（内蔵の音）になる/);
  await row("ジャンプ").getByText("代わりの素材を選ぶ").click();
  await page.click("#assign-remove");
  await copied("#asset-commit");
  await codeIs(`"${jump}": null`);
  await openPurpose("bug");
  await page.click("#asset-notice-sent");
  assert.ok(await page.isHidden("#asset-notice"), "送ったと答えたら消える");
  await openLibrary();
  await row("ジャンプ").getByText("代わりの素材を選ぶ").click();
  await page.fill("#assign-search", second.id);
  await assignRow(second.id).getByText("これにする").click();
  // 離れるときの確認からも確定できる
  await page.click('[data-tab="submit"]');
  await leave("確定してAIへの文章をコピー");
  await codeIs(`"${jump}": "${second.id}"`);
  await openLibrary();
  await row("ジャンプ").getByText("代わりの素材を選ぶ").click();
  await page.click("#assign-remove");
  await copied("#asset-commit");
  await openPurpose("bug");
  assert.match(await copied("#asset-notice-copy"), /「わかりました」とだけ/);
  assert.ok(await page.isHidden("#asset-notice"));
  await page.click('[data-tab="submit"]');
  assert.match(await page.innerText("#checks"), /「ジャンプ」は、代わりの素材がない/);

  // 前の版に戻す依頼では、割り当ては前の版、番号は今のものになる
  await openPurpose("revert");
  const oldest = await page.locator("#pf-revert-ver option").last().getAttribute("value");
  const picks = await page.locator("#pf-revert-ver option").allInnerTexts();
  assert.ok(picks.length >= 3, picks.join("\n"));
  await page.selectOption("#pf-revert-ver", oldest);
  assert.match(await page.textContent("#prompt-preview"), /assetVer: 6,/);
  console.log("代わりの素材と番号: OK");

  // 置きかえ: 使っている素材（内蔵の音も）から選ぶ。ほかの変更とまとめて、番号は1回だけ上がる
  await openLibrary();
  await row("爆発").getByText("この作品に取り込む").click();
  await row("前の音").getByText("この作品に取り込む").click();
  await row("爆発").getByText("使っている素材と置きかえる").click();
  assert.deepEqual(await page.locator("#replace-from option").allInnerTexts(), [
    "「コイン」（内蔵の音）",
    "「ジャンプ」",
  ]);
  await page.fill("#replace-where", "ゴールしたとき");
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "replace.png") });
  await page.click("#replace-ok");
  await page.locator("#replace-dialog").waitFor({ state: "hidden" });
  await row("ジャンプ").getByText("代わりの素材を選ぶ").click();
  await page.fill("#assign-search", third.id);
  await assignRow(third.id).getByText("これにする").click();
  assert.match(await bar.innerText(), /変更 3 件/);
  await page.click("#asset-pending summary");
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "own.png") });
  const swap = await copied("#asset-commit");
  assert.match(swap, /assetVer: 7,/);
  assert.ok(swap.includes(`"coin"（「コイン」） を "${boom}"（自分の素材「爆発」） に書きかえる`));
  assert.ok(swap.includes(`"${boom}": "coin"`) && swap.includes("ゴールしたとき"));
  assert.ok(swap.includes(`"${jump}": "${third.id}"`) && swap.includes(`"se-mine-oaaa": null`));
  // AI が取り込みを書き落としたら補い、頼んだ素材を使っていなければ知らせる
  const head7 = `  assetVer: 7,\n  standIns: { "${jump}": "${third.id}", "se-mine-zzz": "coin" },\n`;
  await pasteCode(aiGame(4, head7));
  await codeIs("this.n = 4");
  const warn = await page.locator(".toast.warn").innerText();
  assert.match(warn, /取り込みを補いました（.*前の音.*頼んだ素材がコードにありません（爆発）/);
  assert.ok((await codeNow()).includes('"se-mine-oaaa": null'));
  assert.ok(!(await codeNow()).includes("se-mine-zzz"), "AI が足した取り込みは入れない");
  await pasteCode(aiGame(5, head7).replace('"coin");', `"${boom}");`));
  await codeIs("this.n = 5");
  // 使っていない素材は外せる
  await openLibrary();
  await row("前の音").getByText("取り込み済み（外す）").click();
  await copied("#asset-commit");
  assert.ok(!(await codeNow()).includes("se-mine-oaaa"));
  assert.ok((await codeNow()).includes("assetVer: 8,"));
  console.log("置きかえ: OK");

  // 名前の変更は全作品で変わる。フォルダを消しても素材は残る
  await openLibrary();
  await row("ジャンプ")
    .getByRole("button", { name: /名前やフォルダ/ })
    .click();
  await page.locator(".asset-opts input").first().fill("新しい名前");
  await page.locator(".asset-opts input").first().press("Enter");
  await until(async () => (await idOf("新しい名前")) === jump, "名前を変えても ID は同じ");
  await page.locator('[data-group="folder:敵の音"]').getByText("このフォルダを削除").click();
  await until(async () => (await stored()).own.every((a) => !a.folder), "フォルダの削除");

  // ZIP で保存して読み込む: 使っている素材だけが入り、もうある素材は増えない
  await page.click('[data-tab="submit"]');
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "submit.png") });
  const waiting = page.waitForEvent("download");
  await page.click("#export-work");
  const zip = join(tmpdir(), `gg-studio-test-${process.pid}.zip`);
  await (await waiting).saveAs(zip);
  assert.deepEqual(
    (await readZip(readFileSync(zip)))
      .map((f) => f.name)
      .filter((n) => /^assets/.test(n))
      .sort(),
    [`assets/${jump}.ogg`, `assets/${boom}.ogg`].sort(),
  );
  await page.setInputFiles("#import-zip", zip);
  await until(async () => (await stored()).projects.length === 3, "ZIP の読み込み");
  const imported = (await stored()).projects.find((p) => !["p1", "p2"].includes(p.key));
  assert.ok(imported.code.includes(`"${jump}": "${third.id}"`));
  assert.equal((await stored()).own.length, 4);

  // 削除: 使っている作品の名前を出す。コードはそのままで、代わりの素材が鳴る
  await openLibrary();
  dialogs.length = 0;
  const target = row("新しい名前");
  if (!(await target.locator(".asset-opts").count()))
    await target.getByRole("button", { name: /名前やフォルダ/ }).click();
  await target.getByText("削除", { exact: false }).last().click();
  await until(async () => (await stored()).own.length === 3, "削除");
  assert.match(dialogs[0], /作品いち/);
  assert.ok(!dialogs[0].includes("作品に"), "使っていない作品は出さない");
  assert.ok((await codeNow()).includes(jump));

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
  assert.match(icon.id, /^icon-mine-/);
  await row("敵").getByText("この作品に取り込む").click();
  assert.match(await row("敵").innerText(), /提出すると: 透明/);
  await copied("#asset-commit");
  await until(
    async () => (await work(imported.key)).code.includes(`"${icon.id}": null`),
    "取り込みの保存",
  );

  // エンジン: ファイルがなければ代わりの素材。それもなければ、音は何もせず、画像は透明（止まらない）
  const silent = Buffer.alloc(44 + 1600);
  silent.write("RIFF", 0);
  silent.writeUInt32LE(36 + 1600, 4);
  silent.write("WAVEfmt ", 8);
  for (const [at, v] of [
    [16, 16],
    [24, 8000],
    [28, 16000],
    [40, 1600],
  ])
    silent.writeUInt32LE(v, at);
  for (const [at, v] of [
    [20, 1],
    [22, 1],
    [32, 2],
    [34, 16],
  ])
    silent.writeUInt16LE(v, at);
  silent.write("data", 36);
  const bench = await context.newPage();
  await bench.goto(`${base}/config.js`);
  await bench.evaluate(
    async ({ image, wav }) => {
      const frame = document.createElement("iframe");
      frame.src = "/studio/play.html";
      addEventListener("message", (e) => {
        if (e.data?.type !== "hello") return;
        const code = `GG.defineGame({ api: 1, meta: { title: "t", author: "a" }, controls: "mouse", timeLimit: 60,
          standIns: { "icon-mine-a": "icon-x", "icon-mine-c": "icon-none", "se-mine-a": "se-x", "bgm-mine-a": "bgm-x" },
          setup(g) {
            const w = (name) => g.add.image({ x: 1, y: 1, name, layer: 1 }).w;
            const log = (window.testLog = { sizes: [w("icon-mine-a"), w("icon-mine-b"), w("icon-mine-c"), w("icon-mine-d")], plays: [] });
            const start = AudioBufferSourceNode.prototype.start, stop = AudioBufferSourceNode.prototype.stop;
            AudioBufferSourceNode.prototype.start = function () { log.plays.push("start"); return start.call(this); };
            AudioBufferSourceNode.prototype.stop = function () { log.plays.push("stop"); return stop.call(this); };
            g.sound.play("se-mine-a"); g.sound.play("se-mine-none");
            g.music.play("bgm-mine-a"); g.music.play("bgm-mine-none");
            log.done = true;
          } });`;
        const assets = { "icon-x": image, "icon-mine-d": image, "se-x": wav, "bgm-x": wav };
        frame.contentWindow.postMessage({ source: "gg-studio", type: "run", code, assets }, "*");
      });
      document.body.append(frame);
      frame.style = "width:640px;height:360px";
    },
    { image: icon.dataUrl, wav: `data:audio/wav;base64,${silent.toString("base64")}` },
  );
  const benchFrame = () => bench.frames().find((f) => f.url().includes("play.html"));
  await until(async () => {
    if (await benchFrame()?.evaluate(() => window.testLog?.done)) return true;
    await bench.locator("iframe").click();
    await bench.waitForTimeout(200);
    return false;
  }, "エンジンの代わりの素材");
  const log = await benchFrame().evaluate(() => window.testLog);
  assert.deepEqual(log.sizes, [size[0], 64, 64, size[0]]);
  assert.deepEqual(log.plays, ["start", "start"], "曲がなければ、今の曲も止めない");
  await bench.close();
  console.log("エンジンの代わりの素材: OK");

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
