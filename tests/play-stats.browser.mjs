// ギャラリーで遊ぶと、遊ばれた記録が統計の受け口に届くかを、本物のブラウザで確かめる（npm run test:browser。先に npm run build）
//   ・最後まで・時間切れ・途中でやめた・もう一度・エラー
//   ・別のタブを見ていた時間は入れない。送れなかった記録は、次に開いたときに送る
//   ・いいねは、遊んでから押せる。もう一度押すと取り消し。開き直しても覚えている。作者には出さない
//     送るのは閉じるときで、連打しても1件
//   ・作者が自分の作品を遊んだ分と、タイトル画面だけ見て閉じた分は送らない
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, resolve } from "node:path";

import { chromium } from "playwright-core";

import { findChrome } from "../scripts/find-chrome.mjs";

const dist = join(resolve(import.meta.dirname, ".."), "dist", "site");
const executablePath = findChrome();
if (!existsSync(join(dist, "gallery.html")) || !executablePath) {
  console.error("dist/site か Chrome がありません。先に npm run build を実行してください。");
  process.exit(1);
}
const AUTHOR = "2026-maple-otter";
const DIR = `games/2026/${AUTHOR}/test-k7q2xm4p`;
const work = {
  path: DIR,
  key: "k7q2xm4p",
  ver: 3,
  group: "2026",
  title: "テスト",
  author: AUTHOR,
  controls: { space: "ジャンプ" },
};
const other = { ...work, path: "games/samples/other", key: "samples/other", group: "samples" };
const code = (body, timeLimit) => `GG.defineGame({
  api: 1,
  meta: { title: "テスト", author: "${AUTHOR}" },
  controls: { space: "ジャンプ" },
  timeLimit: ${timeLimit},
  ${body}
});`;
// 1つ目はスペースでクリア、2つ目は5秒で時間切れ
const GAMES = {
  [DIR]: code(
    `update(g) { if (g.input.pressed("space")) g.end({ cleared: true, stars: 2 }); },`,
    60,
  ),
  "games/samples/other": code(
    `setup(g) { g.wait(0.5, () => { if (window.broken) null.x; }); },`,
    5,
  ),
};
// 統計の受け口。ページを閉じる瞬間の送信は Playwright では横取りできないので、本物のサーバーで受ける
const got = [];
const net = { down: false };
const stats = createServer(async (req, res) => {
  if (net.down) return req.socket.destroy();
  assert.equal(req.method, "POST", "事前確認（プリフライト）なしで送る");
  let body = "";
  for await (const part of req) body += part;
  got.push(...JSON.parse(body).records);
  const headers = { "content-type": "application/json", "access-control-allow-origin": "*" };
  res.writeHead(200, headers).end('{"ok":true}');
});
await new Promise((r) => stats.listen(0, "127.0.0.1", r));
const STATS = `http://127.0.0.1:${stats.address().port}/`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname).slice(1);
  const send = (body, type) => res.writeHead(200, { "content-type": type }).end(body);
  if (path === "config.js")
    return send(
      `window.GG_SITE = ${JSON.stringify({ statsUrl: STATS, games: [work], samples: [other] })};`,
      TYPES[".js"],
    );
  for (const [dir, body] of Object.entries(GAMES))
    if (path === `${dir}/game.js`) return send(body, TYPES[".js"]);
  try {
    send(readFileSync(join(dist, path)), TYPES[extname(path)] ?? "application/octet-stream");
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ executablePath, args: ["--no-sandbox"] });

const errors = [];
/** 新しい端末でギャラリーを開く。届いた記録は got に入る */
async function visitor(options) {
  got.length = 0;
  const context = await browser.newContext(options);
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${base}/gallery.html`);
  return { context, page };
}
const until = async (test, what) => {
  for (let i = 0; i < 200; i++) {
    if (await test()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`待っても、こうならない: ${what}`);
};
const frameOf = (page) => page.frames().find((f) => f.url().includes("play.html"));
const phase = async (page) =>
  (await frameOf(page)
    ?.evaluate(() => window.GG?.snapshot()?.phase)
    .catch(() => "")) ?? "";
/** スペースを押しながら、その場面になるのを待つ（描画が遅いと、1回では届かないことがある） */
const pressUntil = (page, wanted) =>
  until(async () => {
    if (wanted.includes(await phase(page))) return true;
    await page.keyboard.press("Space", { delay: 80 });
    return false;
  }, wanted.join("か"));
const reach = (page, wanted) => until(async () => (await phase(page)) === wanted, wanted);
const open = async (page, title = 0) => {
  await page.locator("#groups .card").nth(title).click();
  await reach(page, "title");
};
const begin = async (page) => {
  await pressUntil(page, ["countdown", "play"]);
  await reach(page, "play");
};

try {
  {
    const { context, page } = await visitor();
    assert.ok(await page.isVisible("#stats-note"));
    // タイトル画面だけ見て閉じた分は送らない
    await open(page);
    await page.click("#player-close");
    // 途中で閉じる
    await open(page);
    await begin(page);
    await page.waitForTimeout(1000);
    await page.click("#player-close");
    await until(() => got.length === 1, "途中でやめた記録が届く");
    const [quit] = got;
    assert.deepEqual(
      [quit.end, quit.work, quit.ver, quit.round, quit.total, quit.device, quit.stars],
      ["quit", "k7q2xm4p", 3, 1, 1, "pc", 0],
    );
    assert.ok(quit.sec >= 1 && quit.sec < 5, `${quit.sec} 秒`);
    assert.ok(!JSON.stringify(got).includes(AUTHOR), "メンバーID は送らない");

    // 最後まで遊び、もう一度遊ぶ
    await open(page);
    await begin(page);
    await pressUntil(page, ["result"]);
    await until(() => got.length === 2, "最後まで遊んだ記録が届く");
    assert.deepEqual(
      [got[1].end, got[1].cleared, got[1].stars, got[1].round, got[1].total],
      ["done", true, 2, 1, 2],
    );
    await begin(page);

    // 画面が隠れたら、いったん「途中でやめた」と送り、続きを遊んだら同じ番号で送り直す
    const setHidden = (hidden) =>
      page.evaluate((hidden) => {
        Object.defineProperty(document, "hidden", { value: hidden, configurable: true });
        document.dispatchEvent(new Event("visibilitychange"));
      }, hidden);
    await setHidden(true);
    await until(() => got.length === 3, "隠れたときの記録が届く");
    assert.deepEqual([got[2].end, got[2].round, got[2].total], ["quit", 2, 3]);
    await page.waitForTimeout(2500);
    await setHidden(false);
    net.down = true;
    await pressUntil(page, ["result"]);
    await page.waitForTimeout(500);
    assert.equal(got.length, 3, "ネットがないので届かない");
    await page.click("#player-close");
    net.down = false;
    await page.reload();
    await until(() => got.length === 4, "開き直すと、送れなかった記録が届く");
    assert.deepEqual([got[3].id, got[3].end], [got[2].id, "done"]);
    assert.ok(got[3].sec - got[2].sec < 2, "隠れていた時間は入れない");
    await page.reload();
    await page.waitForTimeout(500);
    assert.equal(got.length, 4, "届いた記録は、もう送らない");

    // ページごと移っても届く。別の作品なら、端末の目印も変わる
    await open(page, 1);
    await begin(page);
    await page.goto(`${base}/index.html`);
    await until(() => got.length >= 5, "ページを移ったときの記録が届く");
    assert.deepEqual([got[4].end, got[4].work], ["quit", "samples/other"]);
    assert.equal(new Set(got.slice(0, 4).map((r) => r.mark)).size, 1);
    assert.notEqual(got[4].mark, got[0].mark);
    await context.close();
  }
  console.log("途中でやめた・最後まで・もう一度・送り直し: OK");

  {
    // 時間切れと、いいねと、エラー
    const { context, page } = await visitor({ hasTouch: true, isMobile: true });
    await page.locator("#groups .card").nth(1).tap();
    await reach(page, "title");
    const like = page.getByRole("button", { name: "いいね" });
    assert.ok(await like.isDisabled(), "遊ぶまでは押せない");
    await pressUntil(page, ["countdown", "play"]);
    await until(() => got.length === 1, "時間切れの記録が届く");
    assert.deepEqual([got[0].end, got[0].cleared, got[0].device], ["timeup", false, "phone"]);
    assert.ok(got[0].sec >= 5 && got[0].sec < 9, `${got[0].sec} 秒`);
    const calling = () => like.evaluate((b) => b.classList.contains("is-calling"));
    assert.ok(await calling(), "遊び終わったら目立たせる");
    for (let i = 0; i < 5; i++) await like.tap();
    assert.equal(await like.getAttribute("aria-pressed"), "true");
    assert.ok(!(await calling()));
    assert.equal(
      await page.evaluate(() => document.activeElement.tagName),
      "IFRAME",
      "続けて遊べる",
    );
    await frameOf(page).evaluate(() => (window.broken = true));
    await pressUntil(page, ["countdown", "play", "error"]);
    await until(() => got.length === 2, "エラーの記録が届く（いいねは、まだ送らない）");
    assert.deepEqual([got[1].end, got[1].round], ["error", 2]);
    await page.click("#player-close");
    await until(() => got.length === 3, "閉じると、いいねが届く");
    await page.waitForTimeout(300);
    assert.equal(got.length, 3, "連打しても1件。止まった回は、もう送らない");
    const { kind, work: liked, mark, device } = got[2];
    assert.deepEqual([kind, liked, mark, device], ["like", "samples/other", got[0].mark, "phone"]);
    // 開き直しても覚えている。もう一度押すと取り消し
    await page.reload();
    await page.locator("#groups .card").nth(1).tap();
    await until(async () => (await like.getAttribute("aria-pressed")) === "true", "いいねが残る");
    await like.tap();
    await like.tap();
    await page.locator("#player-close").tap();
    await page.waitForTimeout(300);
    assert.equal(got.length, 3, "元に戻したら送らない");
    await page.locator("#groups .card").nth(1).tap();
    await like.waitFor();
    await like.tap();
    await page.reload();
    await until(() => got.length >= 4, "ページを移っても、取り消しが届く");
    assert.deepEqual([got[3].kind, got[3].mark], ["unlike", got[0].mark]);
    assert.notEqual(got[3].id, got[2].id);
    // 返事を待たずに移ったので、もう一度送ることがある。番号が同じなので、二重とわかる
    await page.waitForTimeout(500);
    assert.equal(new Set(got.map((r) => r.id)).size, 4);
    // 同じ作品が、また開いている
    await like.waitFor();
    assert.equal(await like.getAttribute("aria-pressed"), "false");
    assert.ok(await like.isEnabled(), "遊んだことがあれば、また押せる");
    await page.locator("#player-close").tap();
    await page.locator("#groups .card").nth(0).tap();
    await like.waitFor();
    assert.ok(await like.isDisabled(), "ほかの作品は、遊ぶまで押せない");
    await context.close();
  }
  console.log("時間切れ・いいね・エラー: OK");

  {
    // 作者が自分の作品を遊んだ分は送らない
    const { context, page } = await visitor();
    const names = () => page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
    await open(page);
    await page.click("#player-close");
    assert.deepEqual(await names(), [], "制作ページの保存場所を、勝手に作らない");
    await page.evaluate(
      (member) =>
        new Promise((done) => {
          const open = indexedDB.open("gg-studio", 5);
          open.onupgradeneeded = () => open.result.createObjectStore("drafts");
          open.onsuccess = () => {
            const tx = open.result.transaction("drafts", "readwrite");
            tx.objectStore("drafts").put(member, "setting:memberId");
            tx.oncomplete = () => {
              open.result.close();
              done();
            };
          };
        }),
      AUTHOR,
    );
    const like = page.locator(".player-like");
    await open(page);
    await begin(page);
    await pressUntil(page, ["result"]);
    assert.ok(await like.isHidden(), "自分の作品には、いいねを出さない");
    await page.click("#player-close");
    // ほかの人の作品なら送る
    await open(page, 1);
    await begin(page);
    assert.ok(await like.isEnabled());
    await page.click("#player-close");
    await until(() => got.length > 0, "ほかの作品の記録が届く");
    assert.deepEqual(
      got.map((r) => r.work),
      ["samples/other"],
    );
    await context.close();
  }
  console.log("作者の分は数えない: OK");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  server.close();
  stats.close();
}
