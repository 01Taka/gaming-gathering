// サムネイルの絵を、本物のブラウザで確かめる（npm run test:browser。先に npm run build）
//   ・遊び終わる0.5秒前を撮る。最初の1枚はサムネイルになり、2枚目からは候補に足して、タブに印を付ける
//   ・候補は6枚まで。押すとサムネイルになって青い枠が付き、候補なら先頭に固定する。ピン留めした3枚は消えず、並びも変わらない
//   ・サムネイルがないあいだは提出できない
//   ・「自動で撮る」をオフにすると、遊んでも撮らず、印も付けない。X キーは、いつでも候補に足す
//   ・スマホでは、途中で閉じたときの場面も撮る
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
const imagesIn = (id) => page.locator(`${id} img`).evaluateAll((all) => all.map((i) => i.src));
/** 候補（新しい順）とピン留め */
const past = () => imagesIn("#cover-past");
const pins = () => imagesIn("#cover-pins");
/** 青い枠の付いた絵（今のサムネイル） */
const marked = () => imagesIn("#covers [aria-pressed=true]");
const choose = (id, n) => page.locator(`${id} [data-ui=cover-choose]`).nth(n).click();
const openThumb = () => page.click('[data-view="thumb"]');
const openGame = () => page.click('[data-view="game"]');
const dot = () => page.isVisible("#thumb-dot");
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
 * n で絵の回る速さが変わる。3秒で死ぬ。左上の四角は、2〜2.75秒（死ぬ0.5秒前のあたり）だけ白い。
 * 絵は0.25秒おきに残すので、重い機械（1コマ0.05秒）では2.2秒ごろの絵が選ばれる。その分も白くしておく。
 * 右下の四角は、何か押すと青から黄色になる。左下の四角は、遊ぶたびに色が変わる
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
    // 毎回ちがう絵になるように
    g.add.box({ x: 100, y: 650, w: 100, h: 100, color: "#" + Math.random().toString(16).slice(2, 8).padEnd(6, "0"), layer: 20 });
    this.n = ${n};
  },
  update(g, dt) {
    this.pic.angle += ${n * 17} * dt;
    this.mark.color = g.time >= 2 && g.time < 2.75 ? "#ffffff" : "#0000ff";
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
  // 混んだ機械では、画面が押せるようになるのが遅れるので、始まるまで押す
  const stage = page.locator("#stage iframe");
  const frame = await (await stage.elementHandle()).contentFrame();
  await until(async () => {
    await stage.click({ position: { x: 300, y: 150 } });
    await page.waitForTimeout(200);
    const phase = await frame.evaluate(() => window.GG?.snapshot()?.phase);
    return phase === "countdown" || phase === "play";
  }, "ゲームを始める");
  // カウントダウンのうちから押しておく（混んだ機械で始まるのが遅れても、遊んでいるあいだに届くように）
  if (key) await page.keyboard.down(key);
  const reaches = (...phases) =>
    until(
      async () => phases.includes(await frame.evaluate(() => window.GG?.snapshot()?.phase)),
      `${phases.at(-1)} になる`,
    );
  await reaches("ending", "result");
  if (key) await page.keyboard.up(key);
  await reaches("result");
  await page.waitForTimeout(1000); // 撮らないはずの場面を、遅れて撮っていないかも見る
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

  // 貼っただけでは撮らず、提出もできない
  await paste(1);
  await page.waitForTimeout(1500);
  await page.click('[data-tab="submit"]');
  assert.match(await page.innerText("#checks-ng"), /サムネイルがありません（作品を一度遊ぶと/);
  assert.ok(await page.isDisabled("#oneclick-submit"));
  await openThumb();
  assert.equal(await cover(), null);
  assert.ok(await page.isVisible("#cover-empty"));
  await openGame();

  // 最後まで遊ぶと、死ぬ0.5秒前の場面がサムネイルになり、タブに印が付く。開くと消える
  await playToEnd("ArrowLeft");
  await until(dot, "赤い点");
  await shot("cover-dot");
  await openThumb();
  assert.ok(!(await dot()));
  const first = await cover();
  assert.ok(coverBytes(first), "640×360 の JPEG");
  near(await colorAt(first, 0.08, 0.14), [255, 255, 255], "死ぬ0.5秒前");
  near(await colorAt(first, 0.94, 0.9), [255, 255, 0], "押したキーが写る");
  near(await colorAt(first, 0.5, 0.5), [0, 255, 0], "オリジナル画像は代わりの色で写る");
  assert.deepEqual([await past(), await marked()], [[first], [first]]);
  await submitWork(1);
  assert.equal(sent[0].cover, first);
  console.log("最初の1枚と提出: OK");

  // もう一度遊ぶと、候補に足すだけ。提出したままの作品も「未提出の変更あり」にならない
  await openGame();
  await playToEnd();
  await until(dot, "赤い点");
  await page.reload(); // 開き直しても、印は残る
  await page.locator("#play-status").getByText("を実行中").waitFor();
  assert.ok(await dot());
  await openThumb();
  assert.equal(await cover(), first);
  const second = (await past())[1];
  assert.deepEqual(await past(), [first, second], "選んでいる絵は先頭のまま");
  near(await colorAt(second, 0.94, 0.9), [0, 0, 255], "何も押さなかった");
  await page.click('[data-tab="submit"]');
  assert.doesNotMatch(await page.innerText("#submit-status"), /変更があります/);

  // 候補を押すと入れ替わり、出ているタイトル画面もすぐ替わる
  await choose("#cover-past", 1);
  assert.equal(await cover(), second);
  assert.deepEqual([await past(), await marked()], [[second, first], [second]]);
  await openGame();
  const usedInTitle = async () => {
    const png = await page.locator("#stage").screenshot();
    const url = `data:image/png;base64,${png.toString("base64")}`;
    return colorAt(url, (56 + 640 * 0.94) / 1280, (186 + 360 * 0.9) / 720);
  };
  await until(async () => (await usedInTitle())[2] > 200, "タイトル画面");
  await shot("title-live");
  await openThumb();
  await choose("#cover-past", 1);
  await openGame();
  await until(async () => (await usedInTitle())[0] > 200, "タイトル画面が替わる");

  // 途中で動かし直したときと、前の版で遊んだときは撮らない
  await page.locator("#stage iframe").click({ position: { x: 300, y: 150 } });
  await page.waitForTimeout(3500);
  await page.click("#run");
  await paste(2);
  await page.selectOption("#play-version", { index: 1 });
  await page.locator("#play-status").getByText("を実行中").waitFor();
  await playToEnd();
  assert.ok(!(await dot()));
  await page.click("#play-latest");
  await page.locator("#play-status").getByText("を実行中").waitFor();
  console.log("候補: OK");

  // オフにすると、遊んでも足さない
  await openThumb();
  await page.uncheck("#cover-auto");
  await openGame();
  await playToEnd();
  assert.ok(!(await dot()));
  await openThumb();
  assert.deepEqual(await past(), [first, second]);

  // X キー: オフでも、1回遊ぶあいだに何枚でも候補に足せる。今のサムネイルは替えず、オフなら印も付けない
  await openGame();
  await page.click("#run");
  await page.locator("#play-status").getByText("を実行中").waitFor();
  const told = (text) => page.locator("[data-ui=toast]", { hasText: text });
  await page.keyboard.press("x");
  await told("始まってから").waitFor();
  await page.locator("#stage iframe").click({ position: { x: 300, y: 150 } });
  await until(async () => {
    await page.keyboard.press("x");
    await page.waitForTimeout(300);
    return told("候補に足しました").isVisible();
  }, "X キーで撮る");
  await page.locator("#keys").click(); // ゲームの外を押していても撮れる
  await page.keyboard.press("x");
  await shot("cover-key");
  await page.waitForTimeout(500);
  assert.ok(!(await dot()));
  await openThumb();
  const keyShots = (await past()).slice(1, -1);
  assert.ok(keyShots.length >= 2, `${keyShots.length} 枚`);
  assert.deepEqual([await cover(), (await past())[0]], [first, first]);
  near(await colorAt(keyShots[0], 0.5, 0.5), [0, 255, 0], "X キーでも、写るのは代わり");
  await page.check("#cover-auto");
  console.log("自動をオフ・X キー: OK");

  // 何度も遊ぶ代わりに、ゲームの枠から場面を届けて、サムネイルに選ぶ
  let sentShots = 0;
  const again = async () => {
    const frame = await (await page.locator("#stage iframe").elementHandle()).contentFrame();
    const image = await frame.evaluate((hue) => {
      const c = document.createElement("canvas");
      c.width = 640;
      c.height = 360;
      const g = c.getContext("2d");
      g.fillStyle = `hsl(${hue} 80% 50%)`;
      g.fillRect(0, 0, 640, 360);
      const image = c.toDataURL("image/jpeg", 0.85);
      parent.postMessage({ source: "gg", type: "played", image }, "*");
      return image;
    }, sentShots++ * 40);
    await until(async () => (await past()).includes(image), "候補に足す");
    assert.notEqual(await cover(), image);
    await choose("#cover-past", 1);
    assert.equal(await cover(), image);
    return image;
  };
  const hand = await again();
  await again();
  const still = await again();
  const row = await past();
  const older = row[4];
  assert.deepEqual([row[0], row[2], row[3]], [still, hand, first]);

  // ピン留めは3枚まで。候補から外れて、あふれても消えない
  const pinIn = (id, n) => page.locator(`${id} [data-ui=cover-pin]`).nth(n);
  await pinIn("#cover-past", 4).click();
  await pinIn("#cover-past", 3).click();
  await pinIn("#cover-past", 2).click();
  assert.deepEqual(
    [await pins(), await past()],
    [
      [older, first, hand],
      [...row.slice(0, 2), row[5]],
    ],
  );
  assert.ok(await pinIn("#cover-past", 0).isDisabled(), "4枚目は留められない");
  await pinIn("#cover-past", 0).click({ force: true });
  await until(() => page.getByText("ピン留めは3枚までです").isVisible(), "3枚までの知らせ");
  assert.equal((await pins()).length, 3);
  const shots = [row[1], still];
  for (let i = 0; i < 5; i++) {
    shots.push(await again());
  }
  assert.deepEqual(await past(), shots.slice(1).reverse(), "候補は新しい6枚");
  assert.deepEqual(await pins(), [older, first, hand]);

  // 候補のいちばん古い絵を選ぶと先頭に移り、遊んでも先頭のまま、残りの5枚が入れ替わる
  await choose("#cover-past", 5);
  assert.deepEqual(await past(), [still, ...shots.slice(2).reverse()]);
  await openGame();
  await playToEnd();
  await until(dot, "赤い点");
  await openThumb();
  const added = (await past())[1];
  assert.ok(![...shots, first, older, hand].includes(added));
  assert.deepEqual(await past(), [still, added, ...shots.slice(3).reverse()]);
  assert.deepEqual([await cover(), await marked()], [still, [still]]);
  await page.uncheck("#cover-auto");

  // ピン留めの絵を選んでも、どちらの並びも変わらない。外すと候補に戻り、選んでいれば先頭に入る
  const line = await past();
  await choose("#cover-pins", 1);
  assert.deepEqual([await cover(), await marked()], [first, [first]]);
  assert.deepEqual([await pins(), await past()], [[older, first, hand], line]);
  await shot("cover-pins");
  await pinIn("#cover-pins", 1).click();
  assert.deepEqual(
    [await pins(), await past()],
    [
      [older, hand],
      [first, ...line.slice(0, 5)],
    ],
  );
  assert.deepEqual(await marked(), [first]);
  await pinIn("#cover-pins", 0).click();
  assert.deepEqual(await past(), [first, older, ...line.slice(0, 4)]);
  await choose("#cover-pins", 0);
  assert.deepEqual([await cover(), await marked()], [hand, [hand]]);
  console.log("ピン留め: OK");

  // 開き直しても残り、書き出したファイルにも入る
  const kept = [await cover(), await past(), await pins()];
  await page.waitForTimeout(500);
  await page.reload();
  await page.locator("#play-status").getByText("を実行中").waitFor();
  await openThumb();
  assert.deepEqual([await cover(), await past(), await pins()], kept);
  assert.ok(!(await page.isChecked("#cover-auto")));
  await page.click('[data-tab="submit"]');
  const download = page.waitForEvent("download");
  await page.click("#export-work");
  const files = await readZip(readFileSync(await (await download).path()));
  assert.deepEqual(
    Buffer.from(files.find((f) => f.name === "cover.jpg").data),
    Buffer.from(coverBytes(hand)),
  );
  const info = JSON.parse(Buffer.from(files.find((f) => f.name === "gg.json").data).toString());
  assert.deepEqual([info.coverPast, info.coverPins], kept.slice(1));

  // 中継が前の版のままなら、届かないことを知らせる
  oldRelay = true;
  await submitWork(2);
  assert.equal(sent[1].cover, hand);
  await page.locator("[data-ui=toast-warn]", { hasText: "サムネイルは届きませんでした" }).waitFor();
  assert.deepEqual(pageErrors, []);
  console.log("保存と書き出し: OK");
} catch (err) {
  await page.screenshot({ path: join(tmpdir(), "gg-cover-fail.png") }).catch(() => {});
  console.error(`画面: ${join(tmpdir(), "gg-cover-fail.png")}`, pageErrors);
  throw err;
} finally {
  await browser.close();
  server.close();
}
