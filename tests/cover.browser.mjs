// サムネイルの絵を、本物のブラウザで確かめる（npm run test:browser。先に npm run build）
//   ・コードを貼るたびに、裏で適当に遊んで、終わる0.5秒前を1枚撮る
//   ・撮れたら、出ているタイトル画面もすぐ替わる。自分で最後まで遊ぶと、その場面に替わる
//   ・自動更新をオフにすると固定され、遊びながら自分で撮れる。オフのあいだに絵が変わっていなければ、オンに戻しても撮り直さない
//   ・前の絵は5枚まで残り、押すと替わる
//   ・裏で撮るときの動き（ランダム・何も入力しない）を選べる。「撮り直す」で、もう1回撮れる
//   ・提出には必ず付く。撮っている途中なら待つ
//   ・オリジナル画像は写さず、代わりの絵で写す
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright-core";

import { coverBytes, readZip } from "../packages/shared/src/index.ts";
import { findChrome } from "../scripts/find-chrome.mjs";
import { noNativeDialogs, putStored } from "./studio-page.mjs";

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
noNativeDialogs(page, pageErrors);

// にせの中継: 送られたものを覚える。old のあいだは、サムネイルを知らない前の版のふり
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
      .dispatchEvent(
        new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
      );
  }, code);
};
/** 今のサムネイル（なければ null） */
const cover = () =>
  page.evaluate(() => {
    const img = document.getElementById("cover-image");
    return img.hidden ? null : img.src;
  });
/** 前のサムネイル（新しい順） */
const past = () =>
  page.locator("#cover-past-list img").evaluateAll((all) => all.map((img) => img.src));
const shooting = () => page.locator("iframe[name=cover]").count();
/** 画像の中の色 [r, g, b]。x, y は 0〜1 */
const colorAt = (url, x, y) =>
  page.evaluate(
    async ({ src, x, y }) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext("2d");
      g.drawImage(img, 0, 0);
      return [...g.getImageData(img.width * x, img.height * y, 1, 1).data].slice(0, 3);
    },
    { src: url, x, y },
  );
const near = (color, want, what) =>
  assert.ok(
    color.every((v, i) => Math.abs(v - want[i]) < 24),
    `${what}: ${color}`,
  );

const OWN = "icon-mine-a2b3c4";
/**
 * 真ん中に大きなオリジナル画像（代わりは緑）がある作品。
 * n で絵の回る速さが変わる。3秒で死ぬ。左上の四角は、2.25〜2.75秒（死ぬ0.5秒前のあたり）だけ白い。
 * 右下の四角は、何か押すと青から黄色になる
 */
const game = (n) => `GG.defineGame({
  api: 1,
  controls: { move: "移動" },
  timeLimit: 10,
  background: "#203040",
  imports: [],
  standIns: { "${OWN}": "#00ff00" },
  setup(g) {
    this.pic = g.add.image({ name: "${OWN}", x: 640, y: 360, w: 400, h: 400, layer: 20 });
    this.mark = g.add.box({ x: 100, y: 100, w: 200, h: 200, color: "#0000ff", layer: 20 });
    this.used = g.add.box({ x: 1200, y: 650, w: 120, h: 100, color: "#0000ff", layer: 20 });
    this.n = ${n};
  },
  update(g, dt) {
    this.pic.angle += ${n * 17} * dt;
    this.mark.color = g.time >= 2.25 && g.time < 2.75 ? "#ffffff" : "#0000ff";
    if (["left", "right", "up", "down"].some((k) => g.input.isDown(k))) this.used.color = "#ffff00";
    if (g.time >= 3) g.end({ cleared: false, stars: 0 });
  },
});
`;
const paste = async (n) => {
  await pasteCode(n === 1 ? `/* #GG-SETUP\ntitle: みどりの箱\nslug: box\n*/\n${game(1)}` : game(n));
  await page.locator("#play-status").getByText("を実行中").waitFor();
};
/** 見えているゲームを、始めてから結果の画面が出るまで遊ぶ。key があれば、押しておく */
const playToEnd = async (key) => {
  await page.locator("#stage iframe").click({ position: { x: 300, y: 150 } });
  await page.waitForTimeout(2200); // カウントダウン
  if (key) await page.keyboard.down(key);
  await page.waitForTimeout(500);
  if (key) await page.keyboard.up(key);
  await page.waitForTimeout(5000);
};
/** 提出ボタンから送り終わるまで。サムネイルについては何も聞かれない */
const submitWork = async (count) => {
  await page.click("#oneclick-submit");
  await page.locator("#choice-dialog").waitFor();
  assert.doesNotMatch(await page.innerText("#choice-message"), /サムネイル(が|は)/);
  await page.locator("#choice-buttons button", { hasText: "提出する" }).click();
  await until(() => sent.length === count, "提出");
  // 受け付けられると、結果を待つ表示になる（同じ内容は、もう押せない）
  await page
    .locator("#submit-status", { hasText: /をチェックしています|が提出済みです/ })
    .waitFor();
  assert.ok(await page.isDisabled("#oneclick-submit"));
};

try {
  if (process.env.SHOTS) mkdirSync(process.env.SHOTS, { recursive: true });
  await page.goto(`${base}/studio/`);
  await page.locator("#student-dialog input").first().waitFor();
  await putStored(page, "drafts", "2026-maple-otter", "setting:memberId");
  await putStored(page, "drafts", "A26123", "setting:studentId");
  // 赤い画像を、オリジナル素材として入れておく
  const red = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = c.height = 32;
    const g = c.getContext("2d");
    g.fillStyle = "#ff0000";
    g.fillRect(0, 0, 32, 32);
    return c.toDataURL("image/png");
  });
  await putStored(page, "ownAssets", {
    id: OWN,
    label: "赤",
    ext: "png",
    size: 100,
    dataUrl: red,
    genre: "icon",
    folder: "",
    addedAt: 1,
  });
  await page.reload();
  assert.ok(await page.isHidden("#covers"));

  // 貼ってすぐ提出しても、撮り終わるのを待って、サムネイルを付けて送る
  await paste(1);
  for (const id of ["shot", "play", "again"])
    assert.ok(await page.isDisabled(`#cover-${id}`), "自動のあいだは、自分では撮れない");
  await page.click('[data-tab="submit"]');
  await submitWork(1);
  await page.click('[data-view="thumb"]');
  const auto1 = await cover();
  assert.ok(coverBytes(auto1), "640×360 の JPEG");
  assert.equal(sent[0].cover, auto1);
  near(await colorAt(auto1, 0.5, 0.5), [0, 255, 0], "オリジナル画像は代わりの色で写る");
  near(await colorAt(auto1, 0.08, 0.14), [255, 255, 255], "死ぬ0.5秒前");
  assert.ok(await page.isChecked("#cover-auto"));
  assert.ok(await page.isVisible("#cover-play"));
  await shot("cover-auto");
  // 動かし直さなくても、出ているタイトル画面に出る（左の絵のまん中は緑）
  await page.click('[data-view="game"]');
  const titleShot = async () => {
    const png = await page.locator("#stage").screenshot();
    return colorAt(`data:image/png;base64,${png.toString("base64")}`, 376 / 1280, 366 / 720);
  };
  near(await titleShot(), [0, 255, 0], "タイトル画面");
  await shot("title-live");
  // 提出したままの作品は、最後まで遊んでも替わらない
  await playToEnd();
  assert.equal(await cover(), auto1);
  assert.equal((await past()).length, 0);
  console.log("自動の1枚と提出: OK");

  // 貼り直すとサムネイルも新しくなり、次に動かしたときのタイトル画面の背景になる
  await paste(2);
  await page.click('[data-view="thumb"]');
  await until(async () => (await cover()) !== auto1 && !(await shooting()), "自動更新");
  const auto2 = await cover();
  await page.click("#run");
  await page.locator("#play-status").getByText("を実行中").waitFor();
  await page.waitForTimeout(1500);
  await shot("title-cover");
  assert.equal(await shooting(), 0, "同じ中身なら撮り直さない");
  console.log("自動更新: OK");

  // オフにすると固定され、自分で撮れる
  await page.click('[data-view="thumb"]');
  await page.uncheck("#cover-auto");
  await until(() => page.isEnabled("#cover-play"), "自分で撮れる");

  // オフのあいだに絵が変わらなければ、コードが変わっていても、オンに戻したときに撮り直さない
  await paste(4);
  await page.click('[data-view="thumb"]');
  await page.click("#cover-auto");
  await page.locator("[data-ui=toast]", { hasText: "今のサムネイルはそのまま" }).waitFor();
  await page.waitForTimeout(500);
  assert.equal(await shooting(), 0);
  assert.equal(await cover(), auto2);
  assert.ok(await page.isChecked("#cover-auto"));
  await page.click('[data-view="game"]');
  await page.locator("#stage iframe").click({ position: { x: 300, y: 150 } });
  await page.waitForTimeout(4000); // カウントダウンが終わって、遊んでいるところ
  await page.keyboard.press("x");
  await page.waitForTimeout(300);
  assert.equal(await cover(), auto2, "自動更新がオンなら、X キーでは撮らない");
  await page.click('[data-view="thumb"]');
  await page.uncheck("#cover-auto");
  await until(() => page.isEnabled("#cover-play"), "自分で撮れる");
  await paste(3);
  await page.waitForTimeout(2000);
  assert.equal(await shooting(), 0);
  assert.equal(await cover(), auto2, "固定");
  await page.click("#cover-shot");
  await page.locator("[data-ui=toast]", { hasText: "始まってから" }).waitFor();
  await page.locator("#stage iframe").click({ position: { x: 300, y: 150 } });
  await until(async () => {
    await page.keyboard.press("x");
    await page.waitForTimeout(500); // 続けて押して、2枚撮らないように
    return (await cover()) !== auto2;
  }, "X キーで撮る");
  await page.click('[data-view="thumb"]');
  const hand = await cover();
  near(await colorAt(hand, 0.5, 0.5), [0, 255, 0], "自分で撮っても、写るのは代わり");
  await shot("cover-fixed");
  console.log("固定と自分で撮る: OK");

  // 撮り直す: 裏で1回だけ撮る。動きを変えると、押したかどうかが変わる
  const again = async () => {
    const before = await cover();
    await page.click("#cover-again");
    await until(async () => (await cover()) !== before && !(await shooting()), "撮り直す");
    return colorAt(await cover(), 0.94, 0.9);
  };
  near(await again(), [255, 255, 0], "ランダムなら、キーを押している");
  assert.ok(!(await page.isChecked("#cover-auto")));
  await page.selectOption("#cover-input", "none");
  await page.waitForTimeout(500);
  assert.equal(await shooting(), 0, "オフなら、動きを変えただけでは撮らない");
  near(await again(), [0, 0, 255], "何も入力しない");
  const fixed = await cover();

  // 前の絵が新しい順に並ぶ。押すと入れ替わる
  const row = await past();
  assert.deepEqual(row.slice(1), [hand, auto2, auto1], "前の絵");
  await page.locator("#cover-past-list button").nth(2).click();
  assert.equal(await cover(), auto2);
  assert.deepEqual(await past(), [fixed, row[0], hand, auto1]);
  await page.locator("#cover-past-list button").first().click();
  assert.equal(await cover(), fixed);
  const kept = await past();
  assert.deepEqual(kept, [auto2, row[0], hand, auto1]);
  await shot("cover-past");
  console.log("撮り直す・動きを選ぶ: OK");

  // 開き直しても残り、書き出したファイルにも入る
  await page.waitForTimeout(500);
  await page.reload();
  await page.locator("#play-status").getByText("を実行中").waitFor();
  await page.click('[data-view="thumb"]');
  assert.equal(await cover(), fixed);
  assert.deepEqual(await past(), kept);
  assert.ok(!(await page.isChecked("#cover-auto")));
  assert.equal(await page.inputValue("#cover-input"), "none");
  await page.click('[data-tab="submit"]');
  const download = page.waitForEvent("download");
  await page.click("#export-work");
  const files = await readZip(readFileSync(await (await download).path()));
  assert.deepEqual(
    Buffer.from(files.find((f) => f.name === "cover.jpg").data),
    Buffer.from(coverBytes(fixed)),
  );
  const info = JSON.parse(Buffer.from(files.find((f) => f.name === "gg.json").data).toString());
  assert.deepEqual(info.coverPast, kept);

  // 中継が前の版のままなら、届かないことを知らせる
  oldRelay = true;
  await submitWork(2);
  assert.equal(sent[1].cover, fixed);
  await page.locator("[data-ui=toast-warn]", { hasText: "サムネイルは届きませんでした" }).waitFor();

  // オフのあいだに絵を替えていたら、オンに戻すと撮り直す。前の絵は列に残り、5枚を超えると古いものから消える
  await paste(6);
  await page.click('[data-view="thumb"]');
  await page.selectOption("#cover-input", "random"); // 何も入力しないと、毎回同じ絵になる
  await page.click("#cover-auto");
  await until(async () => (await cover()) !== fixed && !(await shooting()), "撮り直し");
  assert.ok(await page.isChecked("#cover-auto"));
  assert.ok(await page.isHidden("#choice-dialog"));
  assert.deepEqual(await past(), [fixed, ...kept]);
  const auto5 = await cover();
  await paste(5);
  await page.click('[data-view="thumb"]');
  await until(async () => (await cover()) !== auto5 && !(await shooting()), "自動更新");
  assert.deepEqual(await past(), [auto5, fixed, ...kept.slice(0, 3)]);

  // 自動更新がオンのまま前の絵を選ぶと、オフになる
  await page.locator("#cover-past-list button").first().click();
  assert.equal(await cover(), auto5);
  assert.ok(!(await page.isChecked("#cover-auto")));
  console.log("保存・オンに戻す・前の絵: OK");

  // 自分で最後まで遊ぶと、死ぬ0.5秒前の場面に替わる。続けて遊んでも、そのたびに替わる
  await page.click("#cover-auto");
  await until(async () => (await cover()) !== auto5 && !(await shooting()), "オンに戻して撮る");
  const auto6 = await cover();
  await page.click('[data-view="game"]');
  await playToEnd("ArrowLeft");
  await page.click('[data-view="thumb"]');
  await until(async () => (await cover()) !== auto6, "遊んだ場面");
  const mine = await cover();
  near(await colorAt(mine, 0.08, 0.14), [255, 255, 255], "死ぬ0.5秒前");
  near(await colorAt(mine, 0.94, 0.9), [255, 255, 0], "押したキーが写る");
  near(await colorAt(mine, 0.5, 0.5), [0, 255, 0], "遊んだ場面でも、代わりの色で写る");
  assert.equal((await past())[0], auto6);
  await page.click('[data-view="game"]');
  await playToEnd(); // 結果の画面から、もう一度
  await until(async () => (await cover()) !== mine, "もう一度遊んだ場面");
  near(await colorAt(await cover(), 0.94, 0.9), [0, 0, 255], "何も押さなかった");
  // 途中で動かし直したら、替わらない
  const last = await cover();
  await page.click("#run");
  await page.locator("#play-status").getByText("を実行中").waitFor();
  await page.waitForTimeout(500);
  await page.locator("#stage iframe").click({ position: { x: 300, y: 150 } });
  await page.waitForTimeout(3500);
  await page.click("#run");
  await page.waitForTimeout(500);
  assert.equal(await cover(), last);
  console.log("自分で遊んだ場面: OK");
  assert.deepEqual(pageErrors, []);
} catch (err) {
  await page.screenshot({ path: join(tmpdir(), "gg-cover-fail.png") }).catch(() => {});
  console.error(`画面: ${join(tmpdir(), "gg-cover-fail.png")}`, pageErrors);
  throw err;
} finally {
  await browser.close();
  server.close();
}
