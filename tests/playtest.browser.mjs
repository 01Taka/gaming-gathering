// マージ前の提出を遊ぶページ（playtest.html）を、本物のブラウザで動かして確かめる（npm run test:browser。先に npm run build）
//   ・提出用のブランチの game.js と、使っているライブラリの素材を読んで動かす
//   ・スマホの画面のスティックとボタンで遊べる。スティックを押したまま、ほかの指でゲームの画面にもさわれる
//   ・エラーと終わらないくり返しを知らせる
//   ・決まった形でないリンクと、ない提出を断る
// GitHub には本当にはつながず、答えをこのテストが返す
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright-core";

import { findChrome } from "../scripts/find-chrome.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist", "site");
if (!existsSync(join(dist, "playtest.html"))) {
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
  const file = join(dist, new URL(req.url, "http://x").pathname);
  if (!file.startsWith(dist) || !existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

const repo = /"repo": "([^"]+)"/.exec(readFileSync(join(dist, "config.js"), "utf8"))[1];
const catalog = JSON.parse(readFileSync(join(root, "library", "catalog.json"), "utf8"));
const se = catalog.assets.find((a) => a.genre === "se").id;
const define = (title, body, controls = 'move: "移動", space: "跳ぶ", shift: "走る"') =>
  `GG.defineGame({ api: 1, meta: { title: "${title}", author: "2026-maple-otter" }, timeLimit: 30, controls: { ${controls} }, ${body} });`;
const WORKS = {
  k7q2xm4p: define(
    "ボタン",
    `setup(g) { window.testSe = "${se}"; }, update(g) { for (const k of ["up", "down", "left", "right", "space", "shift"]) if (g.input.isDown(k)) (window.testKeys ||= {})[k] = true; window.testOld = g.input.isDown("a") === g.input.isDown("space") && g.input.isDown("b") === g.input.isDown("shift"); }`,
  ),
  m3q2xm4p: define("エラー", "\nupdate(g) { nothing.x = 1; }"),
  q3q2xm4p: define("ジャンプ", "update(g) {}", 'move: { horizontal: "移動" }, space: "跳ぶ"'),
  t3q2xm4p: define(
    "タッチ",
    "update(g) { const p = g.input.pointer; window.testPointer = p.isDown ? [p.x, p.y, g.input.isDown('right')] : null; }",
    'move: "移動", drag: "ねらう"',
  ),
  r3q2xm4p: define(
    "分かれた",
    'update(g) { window.testNow = ["up", "down", "left", "right"].filter((k) => g.input.isDown(k)).join(); }',
    'move: { horizontal: "動かす", vertical: "回す" }',
  ),
  n3q2xm4p: define("くり返し", "\nupdate(g) { while (true) {} }"),
};
const pathOf = (id) => `games/2026/2026-maple-otter/${id}-test`;

const browser = await chromium.launch({ executablePath, args: ["--no-sandbox"] });
// 画面の倍率（deviceScaleFactor）は変えない。別のプロセスで動く sandbox の枠には正しく伝わらず、作品がずれて表示される
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
});
await context.addInitScript(() => {
  addEventListener("message", (e) => {
    if (e.data?.type === "run") window.testAssets = e.data.assets;
  });
});
const asked = [];
await context.route(/^https:/, (route) => {
  const url = route.request().url();
  asked.push(url);
  const id = Object.keys(WORKS).find(
    (k) =>
      url ===
      `https://raw.githubusercontent.com/${repo}/refs/heads/submission/2026-maple-otter/${k}/${pathOf(k)}/game.js`,
  );
  return route.fulfill({
    status: id ? 200 : 404,
    headers: { "access-control-allow-origin": "*" },
    contentType: "text/plain; charset=utf-8",
    body: id ? WORKS[id] : "404: Not Found",
  });
});

const open = async (game) => {
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on("console", (m) => m.type() === "warning" && console.log("  画面:", m.text()));
  page.on("pageerror", (e) => console.log("  画面のエラー:", e.message));
  await page.goto(`${base}/playtest.html?game=${encodeURIComponent(game)}`);
  return page;
};
/** 作品が動いている枠 */
async function gameFrame(page) {
  for (let i = 0; i < 100; i++) {
    const f = page.frames().find((x) => x.url().includes("play.html"));
    if (f) return f;
    await page.waitForTimeout(100);
  }
  throw new Error("作品の枠が開きません");
}

/** タイトルが出るまで少しかかるので、始まるまで画面をタップする */
async function startGame(page, started) {
  for (let i = 0; i < 40; i++) {
    if (await started()) return;
    await page.locator("#stage iframe").tap({ position: { x: 195, y: 100 } }); // 縦持ちでは、上にゲームが出る
    await page.waitForTimeout(500);
  }
  throw new Error("作品が始まりません");
}

try {
  // 動く作品: タイトル・素材・スマホのボタン
  const page = await open(pathOf("k7q2xm4p"));
  await page.locator("#title").filter({ hasText: "ボタン" }).waitFor();
  await page.locator("#stage iframe").waitFor();
  assert.equal(
    await page.locator("#stage iframe").getAttribute("sandbox"),
    "allow-scripts allow-pointer-lock",
  );
  const frame = await gameFrame(page);
  await frame.waitForFunction((id) => window.testAssets?.[id], se);
  await startGame(page, () => frame.evaluate(() => !!window.testSe));
  const cdp = await context.newCDPSession(page);
  const touch = (type, touchPoints) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
  const keys = () => frame.evaluate(() => Object.keys((window.testKeys ??= {})).sort());
  const forget = () => frame.evaluate(() => (window.testKeys = {}));
  /** 部品の上の場所。x と y は中心から（1 がふち） */
  const pointOn = async (selector, x = 0, y = 0) => {
    const box = await page.frameLocator("#stage iframe").locator(selector).boundingBox();
    return { x: box.x + (box.width / 2) * (1 + x), y: box.y + (box.height / 2) * (1 + y) };
  };
  for (const [names, point] of [
    [["up"], await pointOn(".gg-stick", 0, -0.8)],
    [["down"], await pointOn(".gg-stick", 0, 0.8)],
    [["left"], await pointOn(".gg-stick", -0.8, 0)],
    [["right"], await pointOn(".gg-stick", 0.8, 0)],
    [["right", "up"], await pointOn(".gg-stick", 0.6, -0.6)],
    [["space"], await pointOn(".gg-space")],
    [["shift"], await pointOn(".gg-shift")],
  ]) {
    await forget();
    await touch("touchStart", [point]);
    await frame.waitForFunction((k) => window.testKeys?.[k], names[0]);
    assert.deepEqual(await keys(), names);
    assert.ok(await frame.evaluate(() => window.testOld)); // 前のボタン名（a・b）も同じに動く
    await touch("touchEnd", []);
    // 指を離したら、押したままにならない
    await page.waitForTimeout(200);
    await forget();
    await page.waitForTimeout(200);
    assert.deepEqual(await keys(), []);
  }
  // 押したまま向きを変えると、前の向きは離れる
  await touch("touchStart", [await pointOn(".gg-stick", 0.8, 0)]);
  await touch("touchMove", [await pointOn(".gg-stick", -0.8, 0)]);
  await page.waitForTimeout(200);
  await forget();
  await page.waitForTimeout(200);
  assert.deepEqual(await keys(), ["left"]);
  await touch("touchEnd", []);
  // すばやく叩いても、押したことになる
  await forget();
  const space = await pointOn(".gg-space");
  await Promise.all([touch("touchStart", [space]), touch("touchEnd", [])]);
  await frame.waitForFunction(() => window.testKeys?.space);
  assert.ok(await page.locator("#error").isHidden());
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "playtest.png") });
  // 閉じるとゲームが止まり、もう一度始められる
  await page.click("#player-close");
  assert.equal(await page.locator("#stage iframe").count(), 0);
  await page.click("#again");
  await page.locator(".player.full iframe").waitFor();
  await page.close();
  console.log("マージ前の作品を遊ぶ: OK");

  for (const [id, text] of [
    ["m3q2xm4p", "エラーで止まりました"],
    ["n3q2xm4p", "くり返し"],
  ]) {
    const bad = await open(pathOf(id));
    await startGame(bad, () => bad.locator("#error").isVisible());
    await bad.locator("#error").filter({ hasText: text }).waitFor();
    await bad.close();
  }
  console.log("エラーと終わらないくり返しを知らせる: OK");

  const missing = await open(pathOf("p3q2xm4p"));
  await missing.locator("#status").filter({ hasText: "見つかりません" }).waitFor();
  await missing.close();
  asked.length = 0;
  for (const bad of [
    "",
    "games/samples/apple-catch",
    "games/2026/2026-maple-otter/../../x/k7q2xm4p-test",
    "https://example.com/k7q2xm4p-test",
    `${pathOf("k7q2xm4p")}?x`,
  ]) {
    const p = await open(bad);
    await p.locator("#status").filter({ hasText: "リンクが正しくありません" }).waitFor();
    await p.close();
  }
  assert.deepEqual(asked, []);
  console.log("ない提出と、正しくないリンクを断る: OK");

  // 使う操作が決まっている作品では、使わないボタンを出さない
  const few = await open(pathOf("q3q2xm4p"));
  await few.locator("#title").filter({ hasText: "ジャンプ" }).waitFor();
  const pad = few.frameLocator("#stage iframe");
  await pad.locator(".gg-stick").waitFor();
  assert.equal(await pad.locator(".gg-stick [data-angle]").count(), 2);
  assert.deepEqual(await pad.locator(".gg-button").allInnerTexts(), ["跳ぶ"]);
  await few.close();
  console.log("使わないボタンを隠す: OK");

  // スティックを押したまま、別の指でゲームの画面をさわる
  const both = await open(pathOf("t3q2xm4p"));
  const bothFrame = await gameFrame(both);
  await startGame(both, () => bothFrame.evaluate(() => window.testPointer !== undefined));
  const frameOf = both.frameLocator("#stage iframe");
  const stick = await frameOf.locator(".gg-stick").boundingBox();
  const canvas = await frameOf.locator("canvas").boundingBox();
  const cdp2 = await context.newCDPSession(both);
  const right = { x: stick.x + stick.width * 0.9, y: stick.y + stick.height / 2, id: 0 };
  const aim = { x: canvas.x + canvas.width / 4, y: canvas.y + canvas.height / 2, id: 1 };
  await cdp2.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [right] });
  await both.waitForTimeout(200);
  assert.equal(
    await bothFrame.evaluate(() => window.testPointer),
    null,
    "スティックは画面のタッチではない",
  );
  await cdp2.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [right, aim] });
  await bothFrame.waitForFunction(() => window.testPointer?.[2]);
  const [x, y] = await bothFrame.evaluate(() => window.testPointer);
  assert.ok(Math.abs(x - 320) < 8 && Math.abs(y - 360) < 8, `ねらった場所: ${x}, ${y}`);
  await both.close();
  console.log("スティックと画面を同時にさわる: OK");

  // 左右と上下で役割が違う作品: 指を離すまで、先に入れた向きだけになる。設定で変えられる
  const apart = await open(pathOf("r3q2xm4p"));
  const apartFrame = await gameFrame(apart);
  await startGame(apart, () => apartFrame.evaluate(() => window.testNow !== undefined));
  const base4 = await apart.frameLocator("#stage iframe").locator(".gg-stick").boundingBox();
  const cdp3 = await context.newCDPSession(apart);
  const slide = async (type, x, y, wanted) => {
    const point = {
      x: base4.x + (base4.width / 2) * (1 + x),
      y: base4.y + (base4.height / 2) * (1 + y),
    };
    const touchPoints = type === "touchEnd" ? [] : [point];
    await cdp3.send("Input.dispatchTouchEvent", { type, touchPoints });
    // 前の答えと同じになることもあるので少し待ち、コマが遅いときは追いつくまで待つ
    await apart.waitForTimeout(150);
    await apartFrame
      .waitForFunction((w) => window.testNow === w, wanted, { timeout: 3000 })
      .catch(async () => {
        const now = await apartFrame.evaluate(() => window.testNow);
        assert.equal(now, wanted, `${type} ${x},${y}`);
      });
  };
  // 向きを決めるときは遊びが広く、決まったあとは、ふつうの遊びに戻る
  await slide("touchStart", 0.4, 0, "");
  await slide("touchMove", 0.8, 0, "right");
  await slide("touchMove", 0, 0, "");
  await slide("touchMove", 0.4, 0, "right");
  await slide("touchMove", 0, -0.8, "");
  await slide("touchMove", -0.2, -0.8, "left");
  await slide("touchEnd", 0, 0, "");
  await slide("touchStart", 0, -0.8, "up");
  await slide("touchMove", 0.8, 0.2, "down");
  await slide("touchEnd", 0, 0, "");
  await apart.click(".player-settings");
  await apart.uncheck('.touch-settings [name="lock"]');
  if (process.env.SHOTS) await apart.screenshot({ path: join(process.env.SHOTS, "settings.png") });
  await apart.click(".touch-settings[open] button");
  await apart.waitForTimeout(500); // 閉じた直後の一瞬は、テストのタッチがまだ枠に届かない
  await slide("touchStart", 0.4, 0, "right");
  await slide("touchMove", 0, -0.8, "up");
  await slide("touchEnd", 0, 0, "");
  await apart.reload();
  await apart.locator('iframe[src*="lock=0"]').waitFor();
  await apart.close();
  console.log("上下か左右に固定する・設定を覚える: OK");
} catch (err) {
  console.error(err);
  if (process.env.SHOTS)
    await context.pages()[0]?.screenshot({ path: join(process.env.SHOTS, "playtest-ng.png") });
  for (const p of context.pages()) console.error(await p.locator("main").innerText());
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
