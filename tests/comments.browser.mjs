// 作品へのコメントを、本物のブラウザと受け口（にせの Google のサービスの上の Code.gs）で通しで確かめる
// （npm run test:browser。先に npm run build）
//   ・ギャラリー: 遊ぶまで押せない。書いているあいだはゲームが止まる。合言葉が違えば聞き直し、文は残る
//   ・自分の作品とサンプルには、ボタンを出さない
//   ・制作ページ: 新しいコメントの数、一覧、AI に頼む文、消す。見たら新しくなくなる
//   ・受け口がなければ、どちらにも何も出さない
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, resolve } from "node:path";

import { chromium } from "playwright-core";

import { findChrome } from "../scripts/find-chrome.mjs";
import { openBox, PASSPHRASE, sha256 } from "./comments-box.mjs";
import { choose, openBrowser, until } from "./studio-page.mjs";

const ANN = "2026-maple-otter";
const BOB = "2026-kind-gull";
const GAME = "k7q2xm4p";
const KEY = "a".repeat(64);
const shot = (page, name) =>
  process.env.SHOTS && page.screenshot({ path: join(process.env.SHOTS, `${name}.png`) });

const box = openBox({
  works: [{ key: GAME, member: ANN, title: "テスト" }],
  keys: [[ANN, GAME, sha256(KEY)]],
});
const net = { down: false };
const receiver = createServer(async (req, res) => {
  if (net.down) return req.socket.destroy();
  assert.equal(req.method, "POST", "事前確認（プリフライト）なしで送る");
  let body = "";
  for await (const part of req) body += part;
  const headers = { "content-type": "application/json", "access-control-allow-origin": "*" };
  res.writeHead(200, headers).end(JSON.stringify(box.post(JSON.parse(body))));
});
await new Promise((r) => receiver.listen(0, "127.0.0.1", r));
const COMMENTS = `http://127.0.0.1:${receiver.address().port}/`;

// ---------------- ギャラリー ----------------
const dist = join(resolve(import.meta.dirname, ".."), "dist", "site");
const executablePath = findChrome();
if (!existsSync(join(dist, "gallery.html")) || !executablePath) {
  console.error("dist/site か Chrome がありません。先に npm run build を実行してください。");
  process.exit(1);
}
const DIR = `games/2026/${ANN}/test-${GAME}`;
const code = `GG.defineGame({
  api: 1,
  gameId: "${GAME}",
  meta: { title: "テスト", author: "${ANN}", ver: 3 },
  controls: { space: "ジャンプ" },
  timeLimit: 60,
  update(g) { if (g.input.pressed("space")) g.end({ cleared: true, stars: 2 }); },
});`;
const work = {
  path: DIR,
  key: GAME,
  ver: 3,
  group: "2026",
  title: "テスト",
  author: ANN,
  controls: { space: "ジャンプ" },
};
const sample = { ...work, path: "games/samples/other", key: "samples/other", group: "samples" };
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
let commentsUrl = COMMENTS;
const site = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname).slice(1);
  const send = (body, type) => res.writeHead(200, { "content-type": type }).end(body);
  const config = { commentsUrl, games: [work], samples: [sample] };
  if (path === "config.js")
    return send(`window.GG_SITE = ${JSON.stringify(config)};`, TYPES[".js"]);
  if (path.startsWith("games/") && path.endsWith("game.js")) return send(code, TYPES[".js"]);
  try {
    send(readFileSync(join(dist, path)), TYPES[extname(path)] ?? "application/octet-stream");
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => site.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${site.address().port}`;
const chrome = await chromium.launch({ executablePath, args: ["--no-sandbox"] });
const errors = [];

/** 新しい端末でギャラリーを開く。settings は、制作ページが覚えている設定 */
async function visitor({ settings, ...options } = {}) {
  const context = await chrome.newContext(options);
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${base}/gallery.html`);
  if (settings)
    await page.evaluate(
      (settings) =>
        new Promise((done) => {
          const open = indexedDB.open("gg-studio", 5);
          open.onupgradeneeded = () => open.result.createObjectStore("drafts");
          open.onsuccess = () => {
            const tx = open.result.transaction("drafts", "readwrite");
            for (const [k, v] of Object.entries(settings))
              tx.objectStore("drafts").put(v, `setting:${k}`);
            tx.oncomplete = () => {
              open.result.close();
              done();
            };
          };
        }),
      settings,
    );
  return { context, page, button: page.locator(".player-comment") };
}
const snapshot = (page) =>
  page
    .frames()
    .find((f) => f.url().includes("play.html"))
    ?.evaluate(() => ({ ...window.GG?.snapshot() }))
    .catch(() => null);
const phase = async (page) => (await snapshot(page))?.phase ?? "";
const open = async (page, n = 0) => {
  await page.locator("#groups .card").nth(n).click();
  await until(async () => (await phase(page)) === "title", "タイトル");
};
const pressUntil = (page, wanted) =>
  until(async () => {
    if (wanted.includes(await phase(page))) return true;
    await page.keyboard.press("Space", { delay: 80 });
    return false;
  }, wanted.join("か"));

/** 読み終わって、はじめのタブが決まってから、作品一覧に移る（早いと、そのあとで別のタブになる） */
async function toWorks(page) {
  await page.locator("[data-tab][aria-selected=true]").waitFor();
  await page.click('[data-tab="projects"]');
}

let studio;
try {
  {
    const { context, page, button } = await visitor({ viewport: { width: 1280, height: 900 } });
    await open(page);
    await button.waitFor();
    assert.ok(await button.isDisabled(), "遊ぶまでは押せない");
    await pressUntil(page, ["countdown", "play"]);
    await until(async () => (await phase(page)) === "play", "始まる");
    await button.click();
    const dialog = page.locator(".comment-dialog");
    await dialog.waitFor();
    // 書いているあいだは止まる。スペースも、ゲームには届かない
    const time = async () => (await snapshot(page)).time;
    const before = await time();
    const text = dialog.locator("textarea");
    await text.fill("敵が少し 速い");
    await text.press("Space");
    await page.waitForTimeout(600);
    assert.equal(await time(), before, "ゲームの時間が進まない");
    assert.equal(await phase(page), "play");
    assert.ok(
      await dialog.locator(".comment-named").isHidden(),
      "メンバーIDを知らなければ聞かない",
    );
    await dialog.getByLabel("こうするともっと良くなりそう").check();
    await shot(page, "comment-write");
    const send = dialog.getByRole("button", { name: "作者だけに送る" });
    const word = dialog.getByLabel("サークルの合言葉");
    await word.fill("ちがう");
    await send.click();
    await dialog.getByText("合言葉が違います").waitFor();
    assert.equal(await text.inputValue(), "敵が少し 速い ", "書いた文は残る");
    await word.fill(PASSPHRASE);
    net.down = true;
    await send.click();
    await dialog.getByText("送れませんでした").waitFor();
    net.down = false;
    await send.click();
    await dialog.getByText("送りました").waitFor();
    assert.equal(box.comments.length, 2);
    await dialog.getByRole("button", { name: "とじる" }).click();
    await until(async () => (await time()) > before, "続きが動く");
    await pressUntil(page, ["result"]);
    // 2件目は、合言葉を聞かない
    await button.click();
    await dialog.waitFor();
    assert.ok(await word.isHidden(), "合言葉を覚えている");
    await dialog.getByLabel("おもしろかった").check();
    await text.fill("<b>楽しい</b>");
    await send.click();
    await dialog.getByText("送りました").waitFor();
    await page.keyboard.press("Escape");
    // サンプルには出さない
    await page.click("#player-close");
    await open(page, 1);
    await page.waitForTimeout(300);
    assert.ok(await button.isHidden(), "サンプル");
    await context.close();
  }
  {
    // スマホ。制作ページで提出したことがあれば合言葉は聞かず、選べばメンバーIDを付ける
    const { context, page, button } = await visitor({
      settings: { memberId: BOB, submitPassphrase: PASSPHRASE },
      viewport: { width: 390, height: 780 },
      hasTouch: true,
      isMobile: true,
    });
    await open(page);
    await pressUntil(page, ["countdown", "play"]);
    await button.tap();
    const dialog = page.locator(".comment-dialog");
    await dialog.waitFor();
    assert.ok(await dialog.getByLabel("サークルの合言葉").isHidden());
    await dialog.getByLabel("うまく動かなかった").check();
    await dialog.locator("textarea").fill("スマホだと 2回目が始まらない");
    await dialog.getByLabel(`自分のメンバーID（${BOB}）を付ける`).check();
    await shot(page, "comment-write-phone");
    await dialog.getByRole("button", { name: "作者だけに送る" }).tap();
    await dialog.getByText("送りました").waitFor();
    await dialog.getByRole("button", { name: "とじる" }).tap();
    await shot(page, "comment-bar-phone");
    await page.setViewportSize({ width: 780, height: 360 });
    await page.waitForTimeout(500);
    await shot(page, "comment-bar-landscape");
    const boxes = await page.evaluate(() =>
      [...document.querySelectorAll(".player-bar button")]
        .filter((b) => b.checkVisibility())
        .map((b) => b.getBoundingClientRect().toJSON()),
    );
    for (const [i, a] of boxes.entries())
      for (const b of boxes.slice(i + 1))
        assert.ok(
          a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top,
          "ボタンが重ならない",
        );
    await context.close();
  }
  {
    const { context, page, button } = await visitor({ settings: { memberId: ANN } });
    await open(page);
    await page.waitForTimeout(300);
    assert.ok(await button.isHidden(), "自分の作品");
    commentsUrl = "";
    await page.reload();
    await until(async () => (await phase(page)) === "title", "タイトル");
    assert.equal(await button.count(), 0, "受け口がない");
    await context.close();
  }
  assert.deepEqual(
    box.comments.slice(1).map((r) => [r[2], r[8], r[9], r[10]]),
    [
      ["こうするともっと良くなりそう", "途中まで", "PC", ""],
      ["おもしろかった", "クリア ★2", "PC", ""],
      ["うまく動かなかった", "途中まで", "スマホ", BOB],
    ],
  );
  console.log("ギャラリーで書く: OK");

  // ---------------- 制作ページ ----------------
  studio = await openBrowser();
  const projects = [
    { key: "p1", updatedAt: 2, gameId: GAME, code, cover: true, submitKey: KEY },
    { key: "p2", updatedAt: 1, gameId: "m3q2xm4p", code: code.replace(GAME, "m3q2xm4p") },
  ];
  projects[0].submittedAs = { memberId: ANN, gameId: GAME };
  const settings = { memberId: ANN, studentId: "A26123", lastProject: "p1" };
  {
    const { page, errors, close } = await studio.openStudio({
      projects,
      settings,
      site: { commentsUrl: COMMENTS },
    });
    await page.getByRole("img", { name: "新しいコメントがあります" }).waitFor();
    await toWorks(page);
    const button = page.locator("[data-ui=comments]");
    await button.getByText("新しいコメント 3").waitFor();
    assert.equal(await button.count(), 1, "提出していない作品には出ない");
    await shot(page, "comment-list");
    await button.click();
    const dialog = page.locator("#comment-dialog");
    const items = dialog.locator("li");
    await items.nth(2).waitFor();
    assert.equal(await dialog.getByText("新しい", { exact: true }).count(), 3);
    await dialog.getByText(`${BOB} と名乗っています`).waitFor();
    await dialog.getByText("<b>楽しい</b>").waitFor(); // 文字のまま
    await shot(page, "comment-read");
    assert.equal(
      await items.nth(1).getByRole("button", { name: "AIに頼む文をコピー" }).count(),
      0,
      "「おもしろかった」には出さない",
    );
    await page.evaluate(() => (navigator.clipboard.writeText = async (t) => (window.copied = t)));
    await items.nth(0).getByRole("button", { name: "AIに頼む文をコピー" }).click();
    const copied = await page.evaluate(() => window.copied);
    assert.match(copied, /原因を調べて直してください/);
    assert.match(copied, /（ver 3）:\n「\nスマホだと 2回目が始まらない\n」/);
    await items.nth(1).getByRole("button", { name: "消す" }).click();
    await choose(page, "消す");
    await until(async () => (await items.count()) === 2, "消える");
    assert.equal(box.comments[2][1], "作者が消した");
    await dialog.getByRole("button", { name: "閉じる" }).click();
    await button.getByText("コメント 2", { exact: false }).waitFor();
    assert.ok(!(await button.innerText()).includes("新しい"), "見たら、新しくなくなる");
    assert.equal(await page.getByRole("img", { name: "新しいコメントがあります" }).count(), 0);
    await page.reload();
    await toWorks(page);
    await button.waitFor();
    assert.ok(!(await button.innerText()).includes("新しい"), "開き直しても覚えている");
    assert.deepEqual(errors, []);
    await close();
  }
  {
    // スマホの幅と、鍵が合わない・受け口がないとき
    const device = { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true };
    const phone = await studio.openStudio({
      projects,
      settings,
      site: { commentsUrl: COMMENTS },
      device,
    });
    await phone.page.locator("#phone-nav [aria-current]").waitFor();
    await phone.page.locator("#phone-nav").getByRole("button", { name: "作品" }).tap();
    await phone.page.locator("[data-ui=comments]").waitFor();
    await shot(phone.page, "comment-list-phone");
    await phone.page.locator("[data-ui=comments]").tap();
    await phone.page.locator("#comment-dialog li").nth(1).waitFor();
    await shot(phone.page, "comment-read-phone");
    const width = await phone.page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(width <= 390, `横にはみ出さない（${width}）`);
    await phone.close();
    for (const [fields, url] of [
      [{ submitKey: "b".repeat(64) }, COMMENTS],
      [{}, ""],
    ]) {
      const s = await studio.openStudio({
        projects: [{ ...projects[0], ...fields }],
        settings,
        site: { commentsUrl: url },
      });
      await toWorks(s.page);
      await s.page.locator("#project-list li").waitFor();
      await s.page.waitForTimeout(500);
      assert.equal(await s.page.locator("[data-ui=comments]").count(), 0);
      assert.deepEqual(s.errors, []);
      await s.close();
    }
  }
  console.log("制作ページで読む: OK");
  assert.deepEqual(errors, []);
} finally {
  await chrome.close();
  await studio?.close();
  site.close();
  receiver.close();
}
