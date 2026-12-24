// 制作ページを、本物のブラウザで動かして確かめる（npm run test:browser。先に npm run build）
//   ・終わらないくり返しを止めて、行番号を出す
//   ・使う操作（controls）にない操作が効かず、3回押すと控えめに知らせる
//   ・全作品のバックアップを、別のブラウザで読み込む。しばらく保存していないとお知らせが出る
//   ・送ったフォームを、貼り付けて実行したときに空にする
//   ・サムネイル（名前・説明）を、手と専用の貼り付け欄で変える
//   ・オリジナル素材: 追加 → 取り込む → AI のコード → 代わりを変える → 入れ替え → ZIP → 削除。
//     変更は、貼り付けたコードが合うまで目立たせておく
//   ・ファイルがないオリジナル素材は、代わりの素材になる（エンジン）
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright-core";

import { makeZip, readZip } from "../packages/shared/src/index.ts";
import { findChrome } from "../scripts/find-chrome.mjs";
import { choose, noNativeDialogs } from "./studio-page.mjs";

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
  `GG.defineGame({ api: 1, gameId: "${id}", meta: { title: "${title}", slug: "test", ver: 1, author: "2026-maple-otter" }, controls: { space: "x" }, timeLimit: 30, setup(g) { ${body} } });`;
const ownAsset = (id, label, body) => ({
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
    },
    {
      key: "p2",
      updatedAt: 1,
      gameId: "m3q2xm4p",
      code: game("作品に", "m3q2xm4p", ""),
    },
  ],
  own: [ownAsset("se-mine-oaaa", "前の音", "AAAA"), ownAsset("se-mine-obbb", "前の枠", "BBBB")],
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
noNativeDialogs(page, pageErrors);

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
/** トップ画面（この作品の素材）の行 */
const mine = (id) => page.locator(`#work-assets li[data-id="${id}"]`);
/** 行の中の素材1つ分（入れ替える先は、入れ替える素材のカードの中にある） */
const part = (id) => page.locator(`#work-assets [data-part="${id}"]`);
const picOf = (id) => part(id).locator("[data-ui=asset-line] [data-ui=pic]");
const standIn = (id) => part(id).locator("[data-ui=stand-in]");
const removeOf = (id) => part(id).getByRole("button", { name: /取り込みをやめる$/ });
const undoOf = (id) => part(id).getByRole("button", { name: /元に戻す$/ });
const isButton = (locator) => locator.evaluate((el) => el.tagName === "BUTTON");
const shot = (name, target = page) => {
  if (process.env.SHOTS) return target.screenshot({ path: join(process.env.SHOTS, `${name}.png`) });
};

try {
  // 作品と素材を入れてから開く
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
  if (process.env.SHOTS) mkdirSync(process.env.SHOTS, { recursive: true });

  const pasteWith = (button) => async (code) => {
    await page.click(button);
    await page.locator("#paste-box").waitFor();
    await page.evaluate((text) => {
      const data = new DataTransfer();
      data.setData("text", text);
      document
        .getElementById("paste-box")
        .dispatchEvent(
          new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
        );
    }, code);
  };
  const pasteCode = pasteWith("#paste-run");
  const copied = async (selector) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.evaluate(() => navigator.clipboard.writeText("")); // 前にコピーしたものを読まないように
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

  // トップ画面には、コードで使っている素材と取り込んだ素材だけが並ぶ。内蔵の音は入れ替えだけできる
  const bar = page.locator("#asset-pending");
  const staged = (id) => mine(id).evaluate((el) => el.hasAttribute("data-staged"));
  const close = () => page.click("#picker-close");
  const openOwn = async (genre = "se") => {
    await page.click("#open-picker");
    await page.click('[data-value="own"]');
    await page.click(`[data-genre="${genre}"]`);
  };
  /** 代わりを選ぶ画面で、さがして選ぶ */
  const pick = async (id) => {
    await page.fill("#lib-search", id);
    await page.locator(`#lib-list li[data-id="${id}"]`).getByRole("button").last().click();
    await page.locator("#picker-dialog").waitFor({ state: "hidden" });
  };
  await page.locator("#play-status").getByText("を実行中").waitFor(); // 開き終わると、タブが選び直される
  await openLibrary();
  await mine(first.id).waitFor();
  assert.equal(await page.locator("#work-assets li").count(), 2);
  assert.ok(await isButton(picOf("coin")), "使っている素材は入れ替えられる");
  assert.ok(await removeOf("coin").isDisabled(), "使っている素材は外せない");
  await mine("coin").getByLabel("コイン を聞いてみる").click();

  // オリジナル素材を追加する。追加しただけでは取り込まれない。ID はここで決まる
  await openOwn();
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
  assert.ok(await bar.isHidden());

  // 取り込むと、変更として覚えておき、目立たせる。コードは変わらない
  const start = await codeNow();
  await row("ジャンプ").getByText("この作品に取り込む").click();
  // 間違えて取り込んでも、選ぶ画面を閉じずにやめられる
  await row("ジャンプ").getByText("取り込みをやめる").click();
  await row("ジャンプ").getByText("この作品に取り込む").click();
  await row("ジャンプ").getByText("取り込み済み").waitFor();
  await shot("picker-own");
  await close();
  assert.match(await bar.innerText(), /素材の変更が、まだゲームに入っていません/);
  // 警告は、押すまで1行目とボタンだけ
  const more = bar.locator("summary");
  const height = async () => (await bar.boundingBox()).height;
  assert.ok((await page.isHidden("#asset-extra")) && (await page.isVisible("#asset-copy")));
  assert.ok(!/まだ入っていない変更/.test(await bar.innerText()) && (await height()) < 100);
  await shot("warning-closed");
  await more.click();
  assert.match(await bar.innerText(), /まだ入っていない変更（1 件）/);
  assert.match(await standIn(jump).innerText(), /代わり:(?:\s|🔊)*無音/);
  assert.ok(await staged(jump));
  assert.ok(!(await isButton(picOf(jump))), "使っていない素材は入れ替えられない");
  // カードのボタンでないところを押すと、名前をコピーする（代わりの行でも、上の素材の名前）
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  for (const place of [
    mine(jump).locator("[data-ui=asset-name]").first(),
    standIn(jump).locator("[data-ui=asset-meta]"),
  ]) {
    await page.evaluate(() => navigator.clipboard.writeText("-"));
    await place.click();
    await until(
      async () => (await page.evaluate(() => navigator.clipboard.readText())) === "ジャンプ",
      "名前のコピー",
    );
  }
  await standIn(jump).getByLabel("無音 を聞いてみる").click();
  await context.clearPermissions();
  assert.equal(await codeNow(), start);
  await removeOf(jump).click();
  assert.ok((await bar.isHidden()) && !(await mine(jump).count()), "元どおりなら変更なし");

  // ライブラリの素材も同じ。変更はすぐ保存され、読み込み直しても残る
  await page.click("#open-picker");
  await page.click('[data-value="library"]');
  await page.click('[data-genre="se"]');
  await page.fill("#lib-search", second.id);
  await page
    .locator(`#lib-list li[data-id="${second.id}"]`)
    .getByText("この作品に取り込む")
    .click();
  await close();
  await until(async () => (await work("p1")).wishes?.imports[second.id], "変更の保存");
  await page.reload();
  await page.locator("#play-status").getByText("を実行中").waitFor(); // 開き終わると、タブが選び直される
  await openLibrary();
  await mine(second.id).waitFor();
  assert.ok(await staged(second.id));
  // 全部やめるときは、中身を見せて確かめる
  await page.click("#asset-discard");
  const listed = await choose(page, "やめる");
  assert.ok(listed.includes(`「${second.name}」を取り込む`), listed);
  assert.ok(await staged(second.id), "いいえなら、そのまま");
  await page.click("#asset-discard");
  await choose(page, "変更をすべてやめる");
  assert.ok((await bar.isHidden()) && !(await mine(second.id).count()));

  // 文章には、差分ではなく理想の状態を全部書く。何度コピーしても同じ
  await openOwn();
  await row("ジャンプ").getByText("この作品に取り込む").click();
  await close();
  await more.click();
  await page.fill("#asset-extra", "ゴールで「ジャンプ」を鳴らして");
  await more.click();
  await more.getByText("お願いあり").waitFor(); // 閉じていても、お願いが入ると分かる
  await more.click();
  const news = await copied("#asset-copy");
  assert.match(news, new RegExp(`imports: \\[\\n {4}"${first.id}",\\n {2}\\],`));
  assert.match(news, new RegExp(`standIns: \\{\\n {4}"${jump}": null,`));
  assert.ok(news.includes(`- ${jump}: 自分の素材「ジャンプ」`));
  assert.ok(news.includes("## 一緒に頼みたいこと\n\nゴールで「ジャンプ」を鳴らして"));
  assert.match(news, /今すぐ game.js の全文を/);
  assert.equal(await copied("#asset-copy"), news);
  assert.equal(await codeNow(), start, "コードは変わらない");
  await shot("top-import");

  // 開発エディタにも同じ警告が出て、そこからもコピーできる。変更が残っているあいだ、素材に関する依頼は送れない
  await openPurpose("bug");
  assert.ok(await bar.isVisible());
  assert.equal(await copied("#asset-copy"), news);
  assert.ok(!(await page.textContent("#prompt-preview")).includes("standIns"), "混ぜない");
  await shot("notice");
  await more.click();
  await shot("notice-closed");
  await more.click();
  assert.ok(await page.isHidden("#asset-discard"), "全部やめるのは素材エディタだけ");
  await page.click("#asset-open");
  assert.ok((await page.isVisible("#work-assets")) && (await page.isHidden("#asset-open")));
  assert.ok(await page.isEnabled("#copy-prompt"), "ほかの依頼は送れる");
  await openPurpose("assets");
  assert.ok((await bar.isVisible()) && (await page.isDisabled("#copy-prompt")));
  assert.match(await page.innerText("#prompt-problem"), /ゲームに入ってから送れます/);
  await more.click();
  await shot("assets-blocked");
  await more.click();

  // AI のコード: ID を直接書き、代わりの素材も書いてある
  const aiGame = (n, head) =>
    `GG.defineGame({\n  api: 1,\n  gameId: "k7q2xm4p",\n${head}  controls: { space: "x" },\n  timeLimit: 30,\n  setup(g) {\n    this.n = ${n};\n    g.sound.play("${jump}");\n    g.sound.play("coin");\n  },\n});`;
  const heads = (to) => `  imports: ["${first.id}"],\n  standIns: { "${jump}": "${to}" },\n`;
  await pasteCode(aiGame(1, heads(second.id)));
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
  // コードが理想に合ったので、警告は消えて、変更は忘れる。送ったお願いも空になる
  await openLibrary();
  assert.ok((await bar.isHidden()) && !(await staged(jump)));
  await until(async () => (await work("p1")).prompts.sync.wish === "", "送ったお願いを消す");
  await until(async () => !Object.keys((await work("p1")).wishes.imports).length, "変更を忘れる");
  // 「素材に関する依頼」が送れるようになり、取り込んだ素材の名前と ID、今の状態が入る
  await openPurpose("assets");
  assert.ok((await page.isEnabled("#copy-prompt")) && (await page.isHidden("#prompt-problem")));
  // 取り込んだ素材と代わりを、その場で見て、名前をコピーできる。編集はできず、ID は出さない
  const list = page.locator("#imported");
  assert.match(await list.locator("summary").innerText(), /取り込んだ素材（2 個）/);
  await list.locator("summary").click();
  const card = list.locator(`li[data-id="${jump}"]`);
  assert.ok(!(await card.innerText()).includes(second.name), "代わりは、はじめは閉じておく");
  const lineHeight = (await card.boundingBox()).height;
  assert.ok(lineHeight < 44, `1行に収める: ${lineHeight}`);
  await shot("imported-closed");
  await card.getByText("代わり ▾").click();
  const shown = await card.innerText();
  assert.ok(shown.includes("ジャンプ") && shown.includes("代わり:") && shown.includes(second.name));
  assert.ok(!/se-(mine|[a-z]+)-/.test(await list.innerText()), await list.innerText());
  const buttons = await list
    .locator("li button[data-ui=icon]")
    .evaluateAll((all) => all.map((b) => b.title));
  assert.deepEqual([...new Set(buttons)].sort(), ["名前をコピー", "聞いてみる"].sort());
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  for (const name of ["ジャンプ", second.name]) {
    await card.getByLabel(`${name}: 名前をコピー`).click();
    await until(
      async () => (await page.evaluate(() => navigator.clipboard.readText())) === name,
      "一覧からの名前のコピー",
    );
  }
  await context.clearPermissions();
  await shot("imported-list");
  const ask1 = await page.textContent("#prompt-preview");
  assert.ok(ask1.includes(`- ${jump}: 自分の素材「ジャンプ」`));
  assert.ok(ask1.includes(`"${jump}": "${second.id}"`));
  assert.ok(!ask1.includes("爆発」"), "取り込んでいない素材は伝えない");
  const auto = page.getByLabel("足りない素材は、AIがライブラリから選ぶ");
  assert.match(ask1, /## 素材一覧（素材ライブラリ）/);
  await auto.uncheck();
  const only = await page.textContent("#prompt-preview");
  assert.ok(!only.includes("## 素材一覧（素材ライブラリ）") && only.includes(`- ${jump}: `));
  await auto.check();
  await openLibrary();
  console.log("取り込みと AI のコード: OK");

  // 代わりを変える: 想定と違う代わりのコードを貼っても、目立たせたまま。↩ は今のコードに合わせる
  assert.ok((await isButton(picOf(jump))) && (await removeOf(jump).isDisabled()));
  assert.equal(await mine(second.id).count(), 0, "代わりに書いただけの素材は、取り込まない");
  assert.ok((await standIn(jump).innerText()).includes(second.name));
  const undoStandIn = standIn(jump).getByRole("button", { name: /元に戻す$/ });
  const highlighted = () => standIn(jump).evaluate((el) => el.hasAttribute("data-changed"));
  await standIn(jump).locator("[data-ui=pic]").click();
  assert.ok(await page.isHidden("#stand-in-view"), "音には色を選べない");
  await shot("stand-in-sound");
  await page.keyboard.press("Escape");
  assert.ok(await bar.isHidden(), "やめると何も変わらない");
  await standIn(jump).locator("[data-ui=pic]").click();
  await pick(third.id);
  assert.ok((await standIn(jump).innerText()).includes(third.name) && (await highlighted()));
  const verNow = async () => Number(/ver: (\d+)/.exec(await codeNow())[1]);
  const ver1 = await verNow();
  await pasteCode(aiGame(1, heads("hit")));
  await codeIs(`"${jump}": "hit"`);
  assert.equal(await verNow(), ver1 + 1, "素材だけの変更でも、バージョンを上げる");
  await page
    .locator("[data-ui=toast-warn]", { hasText: "まだ 1 件コードに入っていません" })
    .waitFor();
  assert.ok((await highlighted()) && (await bar.isVisible()));
  assert.ok((await standIn(jump).innerText()).includes(third.name));
  await undoStandIn.click();
  assert.match(
    await standIn(jump).innerText(),
    /代わり:(?:\s|🔊)*当たる/,
    "今のコードの代わりに戻る",
  );
  assert.ok(await bar.isHidden());
  await pasteCode(aiGame(1, heads("hit")));
  assert.equal(await verNow(), ver1 + 1, "同じコードなら上げない");
  // 頼んだとおりになったら消える。そのあと AI が変えても目立たせず、知らせるだけ
  await standIn(jump).locator("[data-ui=pic]").click();
  await pick(third.id);
  await pasteCode(aiGame(2, heads(third.id)));
  await codeIs("this.n = 2");
  assert.ok((await bar.isHidden()) && !(await highlighted()));
  await pasteCode(aiGame(3, heads("coin")));
  await codeIs("this.n = 3");
  const told = await page.locator("[data-ui=toast-warn]").innerText();
  assert.match(told, /「ジャンプ」の代わりが、「.*」から「コイン」（内蔵の音）に変わりました/);
  assert.ok(await bar.isHidden());

  // 画面の下のお知らせは、押すと消える
  await page.locator("[data-ui=toast-warn]").click();
  assert.equal(await page.locator("[data-ui=toast-warn]").count(), 0);

  // 無音も選べる。自分で選んだ初期値は、AI に変えないように伝える。残したまま提出しようとすると注意が出る
  await standIn(jump).locator("[data-ui=pic]").click();
  await page.locator('#lib-list li[data-id="silent"]').getByText("これにする").click();
  assert.match(await copied("#asset-copy"), new RegExp(`私が選んだので.*\`${jump}\``));
  await page.click('[data-tab="submit"]');
  assert.match(await page.innerText("#checks"), /まだコードに入っていない素材の変更があります/);
  await pasteCode(aiGame(3, heads("coin").replace('"coin"', "null")));
  await codeIs(`"${jump}": null`);
  await page.click('[data-tab="submit"]');
  const checks = await page.innerText("#checks");
  assert.match(checks, /「ジャンプ」は、代わりが初期値のままなので、提出した作品では鳴りません/);
  assert.ok(!checks.includes("まだコードに入っていない"));

  // 前の版に戻す依頼には、前の版の素材が入る。その答えでは、取り込みも前の版に戻る
  // ゲームが始まるとゲームの画面にフォーカスが移るので、書くのはそのあと
  await page.locator("#play-status").getByText("を実行中").waitFor();
  await openPurpose("revert");
  const oldest = await page.locator("#pf-revert-ver option").last().getAttribute("value");
  const picks = await page.locator("#pf-revert-ver option").allInnerTexts();
  assert.ok(picks.length >= 3, picks.join("\n"));
  await page.selectOption("#pf-revert-ver", oldest);
  await page.fill("#pf-revert-wish", "ここから");
  assert.ok(!(await copied("#copy-prompt")).includes(jump), "最初の版には、まだ取り込んでいない");
  await pasteCode(start.replace('"coin"', '"hit"'));
  await codeIs('g.sound.play("hit")');
  assert.ok(!(await codeNow()).includes(jump), "前の版にない取り込みは補わない");
  console.log("代わりの素材と、前の版: OK");

  // 入れ替え: 使っている素材の絵を押して選ぶ。もとの素材が残っているあいだは終わらない
  await pasteCode(aiGame(4, heads("null").replace('"null"', "null")));
  await codeIs("this.n = 4");
  await openLibrary();
  await picOf("coin").click();
  assert.equal(await page.innerText("#picker-title"), "「コイン」（内蔵の音）を入れ替える");
  assert.ok(await page.isHidden("#lib-genre"), "同じジャンルだけ");
  await page.click('[data-value="own"]');
  await shot("swap");
  await row("爆発").getByText("これと入れ替える").click();
  assert.match(await mine("coin").innerText(), /↓ 入れ替え(?:\s|🔊)*爆発/);
  assert.match(await standIn(boom).innerText(), /コイン\s*内蔵の音/, "代わりは前の素材");
  assert.equal(await mine(boom).count(), 0, "新しい素材は、もとの素材のカードの中に出る");
  // 新しい素材の絵を押すと選び直せる。↩ でやめると、取り込みもなくなる
  await picOf(boom).click();
  assert.ok(await row("爆発").getByText("選んである素材").isDisabled());
  await row("前の枠").getByText("これと入れ替える").click();
  assert.equal(await part(boom).count(), 0);
  assert.match(await bar.innerText(), /まだ入っていない変更（1 件）/);
  await undoOf("coin").click();
  assert.ok((await bar.isHidden()) && !(await part("se-mine-obbb").count()));
  await picOf("coin").click();
  await row("爆発").getByText("これと入れ替える").click();
  await openOwn();
  await row("前の音").getByText("この作品に取り込む").click();
  await close();
  await standIn(jump).locator("[data-ui=pic]").click();
  await pick(third.id);
  assert.match(await bar.innerText(), /まだ入っていない変更（3 件）/);
  await shot("top");
  const swap = await copied("#asset-copy");
  assert.ok(swap.includes(`"coin"（「コイン」（内蔵の音）） を、使っているところ全部で "${boom}"`));
  assert.ok(swap.includes(`"${boom}": "coin"`) && swap.includes(`"se-mine-oaaa": null`));
  assert.ok(swap.includes(`"${jump}": "${third.id}"`));
  // 一部だけのコード: できたところだけ消える。取り込みの書き落としは、頼んだものなら残す
  await pasteCode(aiGame(5, heads(third.id).replace("},", ', "se-mine-zzz": "coin" },')));
  await codeIs("this.n = 5");
  assert.match(await bar.innerText(), /まだ入っていない変更（2 件）/);
  assert.ok(!(await codeNow()).includes("se-mine-zzz"), "AI が足した取り込みは入れない");
  assert.ok(!(await codeNow()).includes("se-mine-oaaa"));
  const withBoom = (n, extra = "") =>
    aiGame(n, heads(third.id).replace("},", `, "${boom}": "coin"${extra} },`)).replace(
      '"coin");',
      `"${boom}");`,
    );
  await pasteCode(withBoom(6, ', "se-mine-oaaa": null'));
  await codeIs("this.n = 6");
  assert.ok(await bar.isHidden(), "全部合ったら消える");
  assert.equal(await mine("coin").count(), 0, "使わなくなった内蔵の音は消える");
  // 頼んでいないのに抜けた取り込みと代わりは、前のまま補う
  await pasteCode(aiGame(7, "").replace('"coin");', `"${boom}");`));
  await codeIs("this.n = 7");
  assert.match(
    await page.locator("[data-ui=toast-warn]").innerText(),
    /取り込みを補いました（.*前の音/,
  );
  for (const text of [`"${jump}": "${third.id}"`, `"${boom}": "coin"`, '"se-mine-oaaa": null'])
    assert.ok((await codeNow()).includes(text), text);
  // 使っていない素材は、取り込みをやめられる
  await removeOf("se-mine-oaaa").click();
  assert.ok(await staged("se-mine-oaaa"));
  await undoOf("se-mine-oaaa").click();
  assert.ok(await bar.isHidden());
  await removeOf("se-mine-oaaa").click();
  assert.ok(!(await copied("#asset-copy")).includes("se-mine-oaaa"));
  await pasteCode(withBoom(8));
  await codeIs("this.n = 8");
  assert.ok((await bar.isHidden()) && !(await codeNow()).includes("se-mine-oaaa"));
  console.log("入れ替え: OK");

  // 名前の変更は全作品で変わる。フォルダを消しても素材は残る
  await openOwn();
  await row("ジャンプ")
    .getByRole("button", { name: /名前やフォルダ/ })
    .click();
  await page.locator("[data-ui=asset-opts] input").first().fill("新しい名前");
  await page.locator("[data-ui=asset-opts] input").first().press("Enter");
  await until(async () => (await idOf("新しい名前")) === jump, "名前を変えても ID は同じ");
  assert.match(await mine(jump).innerText(), /新しい名前/);
  await page.locator('[data-group="folder:敵の音"] summary').click();
  await page.locator('[data-group="folder:敵の音"]').getByText("このフォルダを削除").click();
  assert.match(await choose(page, "フォルダを削除する"), /素材は消えません/);
  await until(async () => (await stored()).own.every((a) => !a.folder), "フォルダの削除");
  await close();

  // ZIP で保存して読み込む: 取り込んだ素材だけが入り、もうある素材は増えない
  await page.click('[data-tab="submit"]');
  const waiting = page.waitForEvent("download");
  await page.click("#export-work");
  const zip = join(tmpdir(), `gg-studio-test-${process.pid}.zip`);
  await (await waiting).saveAs(zip);
  const single = await readZip(readFileSync(zip));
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
  await openOwn();
  const target = row("新しい名前");
  if (!(await target.locator("[data-ui=asset-opts]").count()))
    await target.getByRole("button", { name: /名前やフォルダ/ }).click();
  await target.getByText("削除", { exact: false }).last().click();
  if (process.env.SHOTS) {
    await page.locator("#choice-dialog").waitFor();
    await page.screenshot({ path: join(process.env.SHOTS, "delete-own.png") });
  }
  const warned = await choose(page, "削除する");
  await until(async () => (await stored()).own.length === 3, "削除");
  assert.match(warned, /作品いち/);
  assert.ok(!warned.includes("作品に\n"), "使っていない作品は出さない");
  assert.ok((await codeNow()).includes(jump));
  await until(
    async () => /ファイルがありません/.test(await mine(jump).innerText()),
    "なくなった印",
  );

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
  const addImage = async (genre, name) => {
    await page.click(`[data-genre="${genre}"]`);
    await page.click("#own-add");
    await page.setInputFiles("#own-files", {
      name,
      mimeType: "image/png",
      buffer: Buffer.from(sheet, "base64"),
    });
    await page.click("#own-dialog-ok");
  };
  await addImage("icon", "敵.png");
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
  await addImage("bg", "空.png");
  await row("空").getByText("この作品に取り込む").click();
  await close();

  // 画像の代わり: はじめは、アイコンは黒、背景は白。色と絵文字も選べる
  const sky = await idOf("空");
  assert.match(await standIn(icon.id).innerText(), /#000000/);
  assert.match(await standIn(sky).innerText(), /#ffffff/);
  await standIn(sky).locator("[data-ui=pic]").click();
  assert.ok(await page.isHidden("#stand-in-emoji-row"), "背景に絵文字は選べない");
  await page.fill("#stand-in-code", "purple");
  await page.click("#stand-in-color-ok");
  assert.ok(await page.isVisible("#picker-dialog"), "使えない値では閉じない");
  await page.fill("#stand-in-code", "#7b3fe4");
  await page.click("#stand-in-color-ok");
  await standIn(icon.id).locator("[data-ui=pic]").click();
  await page.fill("#stand-in-emoji", "👾");
  await shot("stand-in-icon");
  await page.click("#stand-in-emoji-ok");
  assert.match(await standIn(icon.id).innerText(), /👾\s*絵文字/);
  await shot("top-image");
  // 理想に合ったコードを貼る。AI が画像の代わりを null にしたら、前の代わりのままにして知らせる
  const looks = [`"${icon.id}": "👾"`, `"${sky}": "#7b3fe4"`];
  const withLooks = (await codeNow()).replace("standIns: {", `standIns: { ${looks.join(", ")},`);
  await pasteCode(withLooks);
  await codeIs(looks[1]);
  assert.ok(await bar.isHidden());
  await until(async () => (await work(imported.key)).code.includes(looks[0]), "色と絵文字の保存");
  // お知らせは、すぐあとの別の注意（消した素材の ID）で消えるので、出たものを全部覚えておく
  await page.evaluate(() => {
    window.said = [];
    new MutationObserver((list) => {
      for (const m of list) for (const n of m.addedNodes) window.said.push(n.textContent);
    }).observe(document.querySelector("[data-ui=toasts]"), { childList: true });
  });
  await pasteCode(withLooks.replace('"#7b3fe4"', "null"));
  await until(
    () => page.evaluate(() => window.said.some((t) => t.includes("画像の代わりに null は"))),
    "null のお知らせ",
  );
  assert.ok((await codeNow()).includes(looks[1]));

  // エンジン: ファイルがなければ代わり（素材・色・絵文字）。決めていなければ、音は何もせず、画像は黒か白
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
        const code = `GG.defineGame({ api: 1, meta: { title: "t", author: "a" }, controls: { click: "x" }, timeLimit: 60,
          standIns: { "icon-mine-a": "icon-x", "icon-mine-c": "icon-none", "se-mine-a": "se-x", "bgm-mine-a": "bgm-x",
            "bg-mine-b": "#7b3fe4", "icon-mine-e": "👾" },
          setup(g) {
            const at = (x, name, layer = 1) => g.add.image({ x, y: 200, w: 200, h: 200, name, layer });
            g.add.image({ x: 640, y: 360, name: "bg-mine-none", layer: 0 });
            at(200, "bg-mine-b"); at(500, "icon-mine-none"); at(800, "icon-mine-e");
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
  await bench.waitForTimeout(300);
  const picture = await bench.locator("iframe").screenshot();
  if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, "engine.png"), picture);
  const colors = await bench.evaluate(
    async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const c = document.createElement("canvas");
      [c.width, c.height] = [img.width, img.height];
      const ctx = c.getContext("2d");
      ctx.drawImage(img, 0, 0);
      const k = img.width / 1280;
      return [
        [1100, 600],
        [200, 200],
        [500, 200],
        [800, 200],
      ].map(([x, y]) => [...ctx.getImageData(x * k, y * k, 1, 1).data.slice(0, 3)].join());
    },
    `data:image/png;base64,${picture.toString("base64")}`,
  );
  assert.deepEqual(colors.slice(0, 3), ["255,255,255", "123,63,228", "0,0,0"]);
  assert.notEqual(colors[3], "255,255,255", "絵文字が出る");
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
  noNativeDialogs(other, pageErrors);
  await other.goto(`${base}/studio/`);
  await other.click("#student-dialog-later");
  await other.setInputFiles("#import-zip", zip);
  assert.match(await choose(other), /足した作品: 3/);
  const after = await readAll(other);
  const byKey = (list) => Object.fromEntries(list.map((p) => [p.key, p]));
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
  assert.match(await choose(other), /そのままの作品: 3/);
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

  // 1作品の ZIP を別のブラウザで読み込む: 素材の名前・フォルダ、作品の鍵、まだ入っていない変更も戻る
  const info = JSON.parse(new TextDecoder().decode(single.find((f) => f.name === "gg.json").data));
  assert.ok(info.wishes && info.assetMeta[jump]);
  info.assetMeta[jump].folder = "敵の音";
  info.submitKey = "a".repeat(64);
  info.submittedAs = { memberId: "2026-maple-otter", gameId: "k7q2xm4p" };
  // ファイルのない素材（ほかの作品で消したものなど）についての変更は、数えない
  info.wishes = {
    imports: { [second.id]: true, "se-mine-gone": true },
    swaps: { coin: "se-mine-gone" },
  };
  const moved = makeZip(
    single.map((f) => (f.name === "gg.json" ? { ...f, data: JSON.stringify(info) } : f)),
  );
  const fresh = await (await browser.newContext()).newPage();
  fresh.on("pageerror", (e) => pageErrors.push(e.message));
  noNativeDialogs(fresh, pageErrors);
  await fresh.goto(`${base}/studio/`);
  await fresh.click("#student-dialog-later");
  await fresh.setInputFiles("#import-zip", {
    name: "work.zip",
    mimeType: "application/zip",
    buffer: Buffer.from(moved instanceof Blob ? await moved.arrayBuffer() : moved),
  });
  await until(async () => (await readAll(fresh)).projects.length === 1, "1作品の ZIP の読み込み");
  const got = await readAll(fresh);
  assert.deepEqual(
    got.own.map((a) => [a.label, a.folder]).sort(),
    [
      ["新しい名前", "敵の音"],
      ["爆発", ""],
    ].sort(),
  );
  assert.equal(got.projects[0].submitKey, info.submitKey);
  await fresh.click('[data-tab="library"]');
  await fresh.click("#asset-pending summary");
  assert.match(await fresh.innerText("#asset-pending"), /まだ入っていない変更（1 件）/);
  await fresh.context().close();
  console.log("1作品の ZIP: OK");

  // 終わらないくり返し: 途中で起きても、止めて行番号を出す
  const frameOf = () => page.frames().find((f) => f.url().includes("play.html"));
  const play = async (body) => {
    await page.click('[data-tab="projects"]');
    await page.click("#new-project");
    await pasteCode(
      `GG.defineGame({ api: 1, meta: { title: "くり返し", author: "a" }, timeLimit: 30,\n${body.startsWith("controls:") ? "" : 'controls: { space: "x" },'}\n${body}\n});`,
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
  // カウントダウンが終わって動きだすまで。描画が遅いと、ゲームの時間（1.8秒）も伸びるので長めに待つ
  const started = (fn) => frameOf().waitForFunction(fn, null, { timeout: 40000 });
  await play(`controls: { move: "移動" }, update(g) { ${seen} }`);
  await started(() => window.testSeen);
  assert.equal(await page.innerText("#keys"), "矢印・WASD: 移動、X: サムネイルを撮る");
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
  assert.match(asked, /controls に書いていないので/);
  assert.match(asked, /controls に space: "説明" を足して/);

  // コードが使っていない操作なら、問題ではないと伝える
  await play('controls: { click: "押す" }, update(g) { window.testDone = g.input.pointer.x; }');
  await started(() => window.testDone !== undefined);
  assert.ok(await page.isHidden("#input-hint")); // 動かし直すと消える
  await press("Shift", 3);
  await page.click("#input-hint");
  assert.match(await page.innerText("#input-reason"), /問題ではありません/);
  await page.click("#input-close");

  // 左右だけの作品では、上下は効かない。マウスの位置は、押している間だけ変わる
  const look = `const p = g.input.pointer; const s = (window.testSeen ||= {}); s.x = Math.round(p.x);
    for (const k of ["up", "left"]) if (g.input.isDown(k)) s[k] = true; if (p.isDown) s.held = true; if (p.pressed) s.pressed = true;`;
  const seenNow = () => frameOf().evaluate(() => window.testSeen);
  const stageAt = async (rate) => {
    const box = await page.locator("#stage iframe").boundingBox();
    return [box.x + box.width * rate, box.y + box.height / 2];
  };
  for (const [name, held] of [
    ["click", undefined],
    ["drag", true],
  ]) {
    await play(
      `controls: { move: { horizontal: "移動" }, ${name}: "押す" }, update(g) { ${look} }`,
    );
    if (await page.isVisible("#both-ok")) await page.click("#both-ok");
    await started(() => window.testSeen);
    await page.locator("#stage iframe").focus();
    await press("ArrowUp", 1);
    await press("ArrowLeft", 1);
    await page.mouse.move(...(await stageAt(0.25)));
    await page.waitForTimeout(300);
    assert.deepEqual(await seenNow(), { x: 640, left: true }); // 動かしただけでは変わらない
    await page.mouse.down();
    await until(async () => (await seenNow()).pressed, "押した");
    await page.waitForTimeout(300);
    await page.mouse.up();
    const after = await seenNow();
    assert.ok(Math.abs(after.x - 320) <= 3, `x: ${after.x}`);
    assert.equal(after.held, held);
  }
  assert.deepEqual(pageErrors, []);
  console.log("効かない操作のお知らせ: OK");

  // マウスとキーの両方を使う作品には、最初の1回だけ知らせる
  assert.ok(await page.isHidden("#both-box")); // マウスだけの作品では出ない
  await play('controls: { move: "移動", drag: "撃つ" }, update() {}');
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
    `GG.defineGame({ api: 1, meta: { title: "フォーム", author: "a" }, controls: { space: "x" }, timeLimit: 30, setup() { this.n = ${n}; } });`;
  const purpose = (id) => page.click(`[data-purpose="${id}"]`);
  /** コードが入って、動き出すまで待つ（動き出すとゲーム画面にフォーカスが移るので、入力はそのあと） */
  const placedVer = async (n) => {
    const placed = async () => (await page.inputValue("#code")).includes(`this.n = ${n}`);
    await until(placed, `貼り付け ${n}`);
    await page.locator("#play-status").getByText("を実行中").waitFor();
  };
  // 新しく作る: 作品ができたら空になる（自動で消す設定が切でも）
  await page.click('[data-tab="prompt"]');
  await purpose("bug");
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
  // できたら「新しく作る」の代わりに「変えたい・足したい」が出て、チャットに続けて書けばよいと伝える
  await page.locator("#chat-guide").waitFor();
  assert.match(
    await page.innerText("#chat-guide"),
    /続けて書いて送ってください[\s\S]*新しいAIで途中から始める/,
  );
  assert.equal(await page.getAttribute('[data-purpose="chat"]', "aria-checked"), "true");
  assert.equal(await page.locator('[data-purpose="new"]').count(), 0);
  assert.ok(await page.isHidden("#copy-prompt"));
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "chat.png") });
  // ここで文章を作らずに、チャットの次の答えを貼っても、新しい版になる
  await pasteCode(formGame(11));
  await placedVer(11);
  assert.match(await page.inputValue("#code"), /ver: 2,/);
  await page.click('[data-tab="projects"]');
  await page.click("#new-project");
  assert.equal(await page.inputValue("#pf-new-idea"), "");
  await page.click('[data-tab="projects"]');
  await page.locator("#project-list li").first().click();
  await page.locator("#play-status").getByText("を実行中").waitFor();
  // 切なら、送ったフォームも残る
  await purpose("bug");
  await page.fill("#pf-bug-problem", "体力が減る");
  assert.match(
    await page.locator("summary:has(#prompt-length)").innerText(),
    /^送る文章を見る\s?（約 [\d,]+ 文字）$/,
  );
  await page.click("#copy-prompt");
  await pasteCode(formGame(2));
  await placedVer(2);
  assert.equal(await page.inputValue("#pf-bug-problem"), "体力が減る");
  // 入なら消える。コピーしていない状況は残る
  await page.check("#auto-clear");
  await purpose("newai");
  await page.fill("#pf-newai-wish", "ボスを足す");
  await purpose("bug");
  await page.click("#copy-prompt");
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
  // コピーしたあとに書きかえた欄も残る
  await page.fill("#pf-bug-problem", "音がズレる");
  await page.click("#copy-prompt");
  await page.fill("#pf-bug-problem", "書きかけ");
  await pasteCode(formGame(4));
  await placedVer(4);
  assert.equal(await page.inputValue("#pf-bug-problem"), "書きかけ");
  await purpose("newai");
  assert.equal(await page.inputValue("#pf-newai-wish"), "ボスを足す");
  // ボタン: 今のフォームの文章を全部消す。チェックボックスの設定は残す
  await page.click("#clear-form");
  await choose(page, "すべて消す");
  assert.equal(await page.inputValue("#pf-newai-wish"), "");
  assert.ok(await page.isDisabled("#clear-form"));
  await purpose("assets");
  await page.uncheck("#pf-assets-auto");
  // 補足は、ⓘ を押したときだけ出る
  const tip = page.locator("#purpose-form [data-ui=tip]");
  assert.equal(await tip.locator("[data-ui=tip-body]").isVisible(), false);
  await tip.locator("summary").click();
  assert.match(await tip.locator("[data-ui=tip-body]").innerText(), /「取り込んだ素材」だけ/);
  assert.ok(!(await page.isChecked("#pf-assets-auto"))); // ⓘ を押してもチェックは変わらない
  await page.fill("#pf-assets-usage", "音を鳴らす");
  if (process.env.SHOTS)
    await page.screenshot({ path: join(process.env.SHOTS, "assets-form.png") });
  await page.click("#clear-form");
  await choose(page, "すべて消す");
  assert.equal(await page.inputValue("#pf-assets-usage"), "");
  assert.ok(!(await page.isChecked("#pf-assets-auto")));
  await purpose("bug");
  assert.equal(await page.inputValue("#pf-bug-problem"), "書きかけ");
  assert.deepEqual(pageErrors, []);
  console.log("フォームのクリア: OK");

  // サムネイル: はじめのコードの #GG-SETUP から名前が入り、AI に送る文章には出ない
  const thumbPaste = pasteWith("#thumb-paste");
  const codeHas = (text) =>
    until(async () => (await page.inputValue("#code")).includes(text), `コードに ${text}`);
  const setup =
    "/* #GG-NOTES\n変更点: timeLimit: 60 を 30 に変えた\n*/\n/* #GG-SETUP\ntitle: ねこの魚キャッチ\nslug: cat-fish\n*/\n";
  const thumbGame = (n, extra = "") =>
    `GG.defineGame({\n  api: 1,\n${extra}  controls: { move: "移動" },\n  timeLimit: 30,\n\n  setup() {\n    this.n = ${n};\n  },\n});`;
  await page.click('[data-tab="projects"]');
  await page.click("#new-project");
  await page.click('[data-view="thumb"]');
  assert.ok(await page.isVisible("#thumb-empty"));
  assert.ok(await page.isHidden("#thumb-form"));
  await pasteCode(setup + thumbGame(1));
  await placedVer(1);
  const first1 = await page.inputValue("#code");
  assert.ok(!first1.includes("#GG-SETUP"));
  for (const t of ['title: "ねこの魚キャッチ"', 'slug: "cat-fish"', 'author: "2026-maple-otter"'])
    assert.ok(first1.includes(t), t);
  await page.click('[data-view="thumb"]');
  assert.equal(await page.inputValue("#game-title"), "ねこの魚キャッチ");
  assert.equal(await page.inputValue("#game-description"), "");
  assert.equal(await page.getAttribute("#thumb-show-controls", "alt"), "矢印・WASD: 移動");
  // 見出しの書体が、sandbox の中のゲームにも届いている
  await until(
    () =>
      page
        .frames()
        .find((f) => f.url().includes("play.html"))
        ?.evaluate(() => [...document.fonts].some((f) => f.status === "loaded")),
    "見出しの書体",
  );
  await page.click('[data-tab="submit"]');
  assert.match(await page.innerText("#checks"), /説明が空です/);
  assert.match(
    await page.innerText("#public-card"),
    /ねこの魚キャッチ\s+作: 2026-maple-otter\s+操作: 移動[\s\S]*（説明なし）/,
  );

  // 手で直すとコードに入り、版は増えない。次に AI のコードを貼っても戻らない
  await page.fill("#game-title", "ねこのおさかな大作戦");
  await page.fill("#game-description", "落ちてくる魚を集めよう");
  await page.locator("#game-description").blur();
  await codeHas('description: "落ちてくる魚を集めよう"');
  await codeHas("ver: 1,");
  assert.match(await page.innerText("#checks"), /落ちてくる魚を集めよう/);
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "thumb.png") });
  // ゲームに戻ると、新しいタイトル画面から動かし直す
  await page.click('[data-view="game"]');
  await page.locator("#play-status").getByText("「ねこのおさかな大作戦」を実行中").waitFor();
  if (process.env.SHOTS) {
    await page.waitForTimeout(1500);
    await page.screenshot({ path: join(process.env.SHOTS, "thumb-game.png") });
  }
  await pasteCode(thumbGame(2, '  meta: { title: "AIの名前", description: "AIの説明" },\n'));
  await placedVer(2);
  await codeHas('title: "ねこのおさかな大作戦"');
  await codeHas('description: "落ちてくる魚を集めよう"');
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
  assert.match(
    thumbAsk,
    /GG\.defineGame[\s\S]*## 今の #GG-SETUP[\s\S]*title: ねこのおさかな大作戦/,
  );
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
  await thumbPaste("```text\n#GG-SETUP\ntitle: おさかなパラダイス\n```");
  await codeHas('title: "おさかなパラダイス"');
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
  console.error(`画面: ${join(tmpdir(), "gg-studio-fail.png")}`, pageErrors);
  throw err;
} finally {
  await browser.close();
  server.close();
}
