// 表紙を、本物のブラウザで確かめる（npm run test:browser。先に npm run build）
//   ・コードを貼ると、裏で3枚撮って、サムネイルのタブで選べる。遊びながら自分でも撮れる
//   ・選んだ表紙はタイトル画面の背景になり、コードを貼り直しても変わらない
//   ・提出のとき、表紙がない・前のバージョンのものなら確かめる。表紙も一緒に送る
//   ・オリジナル画像は写さず、代わりの絵で写す
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright-core";

import { coverBytes } from "../apps/studio/rules.js";
import { readZip } from "../apps/studio/zip.js";
import { findChrome } from "../scripts/find-chrome.mjs";

const dist = join(resolve(dirname(fileURLToPath(import.meta.url)), ".."), "dist", "site");
const executablePath = findChrome();
if (!existsSync(join(dist, "studio", "index.html")) || !executablePath) {
  console.error("先に npm run build を実行してください（Chrome もいります）。");
  process.exit(1);
}
const RELAY = "https://script.google.com/macros/s/test/exec";
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
const server = createServer((req, res) => {
  const path = join(dist, decodeURIComponent(new URL(req.url, "http://x").pathname));
  const file = path.endsWith("/") ? join(path, "index.html") : path;
  if (!file.startsWith(dist) || !existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" });
  // ワンクリック提出が使えるサイトとして開く（送り先は、下のにせの中継）
  if (path.endsWith("config.js"))
    return res.end(readFileSync(file) + `;GG_SITE.submitUrl = "${RELAY}";`);
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch({ executablePath, args: ["--no-sandbox"] });
const context = await browser.newContext({
  viewport: { width: 1280, height: 900 },
  acceptDownloads: true,
});
// 見えている枠と裏の枠に渡されたものを覚えておく
await context.addInitScript(() => {
  addEventListener("message", (e) => {
    if (e.data?.type === "run") window.testRun = e.data;
  });
});
const page = await context.newPage();
page.setDefaultTimeout(15000);
const pageErrors = [];
page.on("pageerror", (e) => pageErrors.push(e.message));
const dialogs = [];
page.on("dialog", (d) => {
  dialogs.push(d.message());
  d.accept();
});

// にせの中継: 送られたものを覚える。old のあいだは、表紙を知らない前の版のふり
const sent = [];
let oldRelay = false;
await context.route(`${RELAY}**`, (route) => {
  const body = JSON.parse(route.request().postData());
  if (body.action === "submit") sent.push(body);
  const done = { ok: true, state: "ok", launch: "ok", message: "", prUrl: "" };
  const accepted = {
    ok: true,
    ticket: `t00000${sent.length}`,
    ...(oldRelay ? {} : { cover: !!body.cover }),
  };
  return route.fulfill({
    contentType: "application/json",
    headers: { "access-control-allow-origin": "*" },
    body: JSON.stringify(body.action === "submit" ? accepted : done),
  });
});

const until = async (check, what, times = 300) => {
  for (let i = 0; i < times; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`時間切れ: ${what}`);
};
const shot = async (name) => {
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `${name}.png`) });
};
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
const picks = () => page.locator("#cover-list .cover-pick");
const chosen = () =>
  page
    .locator('#cover-list .cover-pick[aria-pressed="true"] img')
    .getAttribute("src", { timeout: 2000 });
const shooting = () => page.locator("iframe.cover-frame").count();
/** 画像の真ん中の色 [r, g, b] */
const middle = (url) =>
  page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0);
    return [...g.getImageData(img.width / 2, img.height / 2, 1, 1).data].slice(0, 3);
  }, url);
const near = (color, want, what) =>
  assert.ok(
    color.every((v, i) => Math.abs(v - want[i]) < 24),
    `${what}: ${color}`,
  );

const OWN = "icon-mine-a2b3c4";
/** 真ん中に大きなオリジナル画像（代わりは緑）がある作品 */
const game = (n) => `GG.defineGame({
  api: 1,
  controls: "move",
  timeLimit: 10,
  background: "#203040",
  imports: [],
  standIns: { "${OWN}": "#00ff00" },
  setup(g) {
    this.pic = g.add.image({ name: "${OWN}", x: 640, y: 360, w: 400, h: 400 });
    this.n = ${n};
  },
  update(g, dt) {
    this.pic.angle += 40 * dt;
  },
});
`;

try {
  if (process.env.SHOTS) mkdirSync(process.env.SHOTS, { recursive: true });
  await page.goto(`${base}/studio/`);
  await page.locator("#student-dialog input").first().waitFor();
  await page.evaluate(async () => {
    const { setSetting } = await import("./store.js" + "");
    await setSetting("memberId", "2026-maple-otter");
    await setSetting("studentId", "A26123");
  });
  // 赤い画像を、オリジナル素材として入れておく
  await page.evaluate(async (id) => {
    const c = document.createElement("canvas");
    c.width = c.height = 32;
    const g = c.getContext("2d");
    g.fillStyle = "#ff0000";
    g.fillRect(0, 0, 32, 32);
    const { saveOwnAsset } = await import("./store.js" + "");
    await saveOwnAsset({
      id,
      label: "赤",
      ext: "png",
      size: 100,
      dataUrl: c.toDataURL("image/png"),
      genre: "icon",
      folder: "",
      addedAt: 1,
    });
  }, OWN);
  await page.reload();
  assert.ok(await page.isHidden("#covers"));

  // 貼ると、裏で3枚撮る。ゲームの画面のまま、遊ぶのをじゃましない
  await pasteCode(`/* #GG-SETUP\ntitle: みどりの箱\nslug: box\n*/\n${game(1)}`);
  await page.locator("#play-status").getByText("を実行中").waitFor();
  await until(shooting, "裏で撮り始める");
  assert.ok(await page.isVisible("#view-game"));
  await page.click('[data-view="thumb"]');
  await shot("cover-shooting");
  await until(async () => (await picks().count()) === 3 && !(await shooting()), "3枚");
  assert.match(await page.innerText("#cover-note"), /まだ選んでいません/);
  for (const url of await picks()
    .locator("img")
    .evaluateAll((list) => list.map((i) => i.src))) {
    assert.ok(coverBytes(url), "640×360 の JPEG");
    near(await middle(url), [0, 255, 0], "オリジナル画像は代わりの色で写る");
  }
  console.log("自動の3枚: OK");

  // 遊びながら撮る。自分の画面ではオリジナル画像（赤）でも、写るのは代わり（緑）
  await page.click("#cover-play");
  await page.click("#cover-shot");
  await page.locator(".toast", { hasText: "始まってから" }).first().waitFor();
  await page.locator("#stage iframe").click({ position: { x: 300, y: 150 } });
  await page.waitForTimeout(4500); // カウントダウン
  await page.click("#cover-shot");
  await page.locator(".toast", { hasText: "候補に入れました" }).first().waitFor();
  await shot("cover-play");
  await page.click('[data-view="thumb"]');
  assert.equal(await picks().count(), 4);
  near(await middle(await picks().nth(3).locator("img").getAttribute("src")), [0, 255, 0], "手");
  console.log("自分で撮る: OK");

  // 表紙がないまま提出: 1つの確認画面の中で選べる
  await page.click('[data-tab="submit"]');
  await page.fill("#game-how", "← → で動かそう");
  await page.locator("#game-how").blur();
  await page.click("#oneclick-submit");
  assert.match(await page.innerText("#choice-message"), /表紙をまだ選んでいません[^]*自動で決まり/);
  assert.equal(await page.locator("#choice-extra .cover-pick").count(), 4);
  await shot("submit-none");
  await page.locator("#choice-extra .cover-pick").nth(1).click();
  await shot("submit-picked");
  await page.locator("#choice-buttons button", { hasText: "提出する" }).click();
  await until(() => sent.length === 1, "提出");
  assert.ok(coverBytes(sent[0].cover));
  assert.equal(await chosen(), sent[0].cover);
  await until(async () => !(await page.isDisabled("#oneclick-submit")), "提出の終わり");

  // コードも表紙も同じなら送らない。表紙だけ変えたら送れる。今の表紙なら何も聞かない
  await page.locator("#oneclick-result .now, #oneclick-result .ok").first().waitFor();
  await page.waitForTimeout(7000); // 結果が届くのを待つ（6秒ごと）
  await page.click("#oneclick-submit");
  await until(
    () => dialogs.some((d) => /コードも表紙もまったく同じ/.test(d)),
    "同じ中身のお知らせ",
  );
  await picks().nth(3).click();
  await shot("cover-chosen");
  await page.click("#oneclick-submit");
  assert.ok(!/表紙/.test(await page.innerText("#choice-message")));
  assert.equal(await page.locator("#choice-extra > *").count(), 0);
  await page.locator("#choice-buttons button", { hasText: "提出する" }).click();
  await until(() => sent.length === 2, "表紙だけの出し直し");
  assert.equal(sent[1].code, sent[0].code);
  assert.notEqual(sent[1].cover, sent[0].cover);
  console.log("提出: OK");

  // タイトル画面の背景になる。貼り直しても表紙はそのままで、前のバージョンのものだと知らせる
  const kept = await chosen();
  await pasteCode(game(2));
  await page.locator("#play-status").getByText("を実行中").waitFor();
  const frame = page.frames().find((f) => f.url().includes("play.html") && f.name() !== "cover");
  assert.equal(await frame.evaluate(() => window.testRun.cover), kept);
  await page.waitForTimeout(500);
  await shot("title-cover");
  await until(shooting, "貼り直したあとも撮る");
  await page.click('[data-view="thumb"]');
  await until(async () => !(await shooting()) && (await picks().count()) >= 4, "撮り直し");
  assert.equal(await chosen(), kept);
  await until(
    async () => /前のバージョン/.test(await page.innerText("#cover-note")),
    "古い表紙のお知らせ",
  );
  // 名前や説明を直しただけでは、古いことにならない
  await picks().nth(0).click();
  await until(async () => (await page.innerText("#cover-note")) === "", "選び直し");
  await page.fill("#game-title", "あおの箱");
  await page.locator("#game-title").blur();
  await page.waitForTimeout(500);
  assert.equal(await page.innerText("#cover-note"), "");

  // 前のバージョンの表紙で提出: その場で選び直すか、このまま出すか
  await pasteCode(game(3));
  await page.locator("#play-status").getByText("を実行中").waitFor();
  oldRelay = true;
  await page.click("#oneclick-submit");
  assert.match(await page.innerText("#choice-message"), /表紙は、前のバージョンで撮った/);
  // 今の表紙と並べて、今のバージョンで撮った3枚も出す
  await until(
    async () => (await page.locator("#choice-extra .cover-pick").count()) >= 4,
    "今のバージョンの候補",
  );
  await shot("submit-old");
  await page.locator("#choice-buttons button", { hasText: "やめる" }).click();
  assert.equal(sent.length, 2);
  await page.click("#oneclick-submit");
  await page.locator("#choice-buttons button", { hasText: "提出する" }).click();
  await until(() => sent.length === 3, "そのまま提出");
  // 中継が前の版のままなら、表紙が届かないことを知らせる
  await page.locator(".toast", { hasText: "表紙はまだ送れない" }).waitFor();

  // 開き直しても選んだ表紙は残り、書き出したファイルにも入る
  await page.waitForTimeout(500);
  const last = await chosen();
  await page.reload();
  await page.locator("#play-status").getByText("を実行中").waitFor();
  await page.click('[data-view="thumb"]');
  assert.equal(await chosen(), last);
  await page.click('[data-tab="submit"]');
  const download = page.waitForEvent("download");
  await page.click("#export-work");
  const files = await readZip(readFileSync(await (await download).path()));
  assert.deepEqual(
    Buffer.from(files.find((f) => f.name === "cover.jpg").data),
    Buffer.from(coverBytes(last)),
  );
  assert.deepEqual(pageErrors, []);
  console.log("貼り直しと保存: OK");

  // ギャラリー: 公開中の作品の表紙が、カードに出る
  await page.goto(`${base}/gallery.html`);
  await page.locator(".has-cover").first().waitFor();
  await shot("gallery");
  console.log("ギャラリーの表紙: OK");
} catch (err) {
  await page.screenshot({ path: join(tmpdir(), "gg-cover-fail.png") }).catch(() => {});
  console.error(`画面: ${join(tmpdir(), "gg-cover-fail.png")}`, pageErrors, dialogs);
  throw err;
} finally {
  await browser.close();
  server.close();
}
