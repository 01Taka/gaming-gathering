// トップページとギャラリーを、本物のブラウザで確かめる（npm run test:browser。先に npm run build）
//   ・サムネイルのカードから、その作品が開く。遊ぶ画面は、選んだときだけ出る
//   ・「ピックアップ」は日付で決まる作品から始まり、自動で切り替わる。押そうとしている間は止まる
//   ・「フィルター」を開いて、操作と自信作で絞り込める
//   ・スマホの幅でも、横にはみ出さない
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright-core";

import { fromToday } from "../apps/site/works.ts";
import { findChrome } from "../scripts/find-chrome.mjs";

const dist = join(resolve(dirname(fileURLToPath(import.meta.url)), ".."), "dist", "site");
const executablePath = findChrome();
if (!existsSync(join(dist, "gallery.html")) || !executablePath) {
  console.error("dist/site か Chrome がありません。先に npm run build を実行してください。");
  process.exit(1);
}
const MIME = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".jpg": "image/jpeg",
};
const server = createServer((req, res) => {
  const path = join(dist, decodeURIComponent(new URL(req.url, "http://x").pathname));
  try {
    const body = readFileSync(path.endsWith("/") ? join(path, "index.html") : path);
    res.writeHead(200, { "content-type": MIME[extname(path)] ?? "text/html" }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch({ executablePath, args: ["--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const problems = [];
page.on("pageerror", (e) => problems.push(e.message));
page.on("response", (r) => {
  if (r.status() >= 400 && !r.url().endsWith("favicon.ico")) problems.push(r.url());
});
const shot = async (name) => {
  if (process.env.SHOTS)
    await page.screenshot({ path: join(process.env.SHOTS, `${name}.png`), fullPage: true });
};
/** 見えているサムネイルが読み込めているか */
const coversLoaded = () =>
  page.waitForFunction(() => {
    const all = [...document.querySelectorAll(".cover img")].filter((i) => i.checkVisibility());
    const seen = all.filter((i) => i.getBoundingClientRect().top < innerHeight);
    return seen.length > 0 && seen.every((i) => i.complete && i.naturalWidth === 640);
  });
const noOverflow = async () =>
  assert.ok(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    "横にはみ出している",
  );
const titles = () => page.locator(".card:visible strong").allInnerTexts();

try {
  if (process.env.SHOTS) mkdirSync(process.env.SHOTS, { recursive: true });

  // トップページ: 3つの入り口と、サムネイルのカード
  await page.goto(`${base}/`);
  assert.deepEqual(
    await page.locator(".door").evaluateAll((all) => all.map((a) => a.getAttribute("href"))),
    ["studio/", "gallery.html", "festival/"],
  );
  await coversLoaded();
  await shot("top");
  const first = page.locator(".card").first();
  const title = await first.locator("strong").innerText();
  await first.click();
  await page.waitForURL(/gallery\.html\?play=/);
  assert.equal(await page.innerText("#player-title"), title);
  assert.ok(await page.isHidden("#pickup"));
  assert.equal(await page.locator('.card[aria-current="true"] strong').innerText(), title);
  const sandbox = await page.locator("#stage iframe").getAttribute("sandbox");
  assert.equal(sandbox, "allow-scripts allow-pointer-lock");
  await page.frameLocator("#stage iframe").locator("canvas").waitFor();
  await page.waitForTimeout(500);
  await shot("gallery-play");
  console.log("トップページから遊ぶ: OK");

  // 閉じると、ゲームは止まり、ピックアップに戻る
  await page.click("#player-close");
  assert.ok(await page.isHidden("#player"));
  assert.equal(await page.locator("#stage iframe").count(), 0);
  assert.equal(new URL(page.url()).search, "");
  await coversLoaded();
  await shot("gallery");
  const today = await page.innerText("#pickup .is-on h2");
  assert.equal(today, title, "トップページの先頭と、ピックアップの先頭は同じ");
  await page.click("#pickup .is-on button");
  assert.equal(await page.innerText("#player-title"), today);
  await page.reload();
  assert.equal(await page.innerText("#player-title"), today, "開き直しても同じ作品");
  // フォルダの名前（ID が先だった前の形）や作者が変わる前のリンク
  const moved = await page.evaluate(() => {
    const { key, title } = window.GG_SITE.games.find((g) => /\d/.test(g.key));
    return { key, title };
  });
  await page.goto(`${base}/gallery.html?play=games/2026/x-old-member-1/${moved.key}-old-name`);
  assert.equal(await page.innerText("#player-title"), moved.title, "前のリンクでも同じ作品");
  await page.goto(`${base}/gallery.html?play=games/none`);
  assert.ok(await page.isVisible("#pickup"), "ない作品のリンクなら、いつもの画面");
  console.log("ギャラリーで遊ぶ・閉じる: OK");

  // 最初に出す作品は、日本時間で日が変わると次へ進み、全部の作品に回る
  const at = (iso) => fromToday(["a", "b", "c"], Date.parse(iso))[0];
  const picks = [
    "2026-12-23T00:00",
    "2026-12-23T23:59",
    "2026-12-24T00:00",
    "2026-12-25T12:00",
  ].map((t) => at(`${t}:00+09:00`));
  assert.equal(picks[0], picks[1]);
  assert.equal(new Set(picks).size, 3);
  assert.deepEqual(fromToday([]), []);
  console.log("今日の作品: OK");

  // ピックアップ: 残り時間のバーが終わると切り替わる。待たずに、アニメーションを進めて確かめる
  const picked = () => page.textContent("#pickup .is-on h2");
  const bar = (f) =>
    page.locator(".pickup-bar span").evaluate((e, f) => {
      const [a] = e.getAnimations();
      if (f === "finish") a?.finish();
      return a?.playState;
    }, f);
  const next = async (from) => {
    await bar("finish");
    await page.waitForFunction(
      (t) => document.querySelector("#pickup .is-on h2").textContent !== t,
      from,
    );
  };
  const away = () => page.mouse.move(5, 5);
  await page.goto(`${base}/gallery.html`);
  await away();
  const works = await page
    .locator("#pickup h2")
    .evaluateAll((all) => all.map((h) => h.textContent));
  assert.ok(works.length > 2);
  assert.equal(await picked(), works[0], "最初は、今日の作品");
  assert.equal(await bar(), "running");
  assert.equal(await page.locator("#pickup .cover img").count(), 2, "画像は、次の作品の分まで");
  const top = () => page.locator("#filter").evaluate((e) => e.getBoundingClientRect().top);
  // 操作は、右下の角にまとめる。スマホの幅でも「遊ぶ」に重ならない
  for (const width of [320, 375, 701, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const box = (selector) => page.locator(selector).boundingBox();
    const [button, controls, line] = [
      await box("#pickup .is-on button"),
      await box(".pickup-controls"),
      await box(".pickup-bar"),
    ];
    assert.ok(button.x + button.width <= controls.x, `幅 ${width}: 「遊ぶ」に重なっている`);
    assert.ok(controls.y + controls.height <= line.y, `幅 ${width}: バーより下にある`);
    const text = await box("#pickup .is-on .pickup-text span:last-of-type");
    assert.ok(text.y + text.height <= controls.y, `幅 ${width}: 操作の説明に重なっている`);
    const [toggle, back, forward] = [
      await box(".pickup-toggle"),
      await box("[aria-label=前の作品]"),
      await box("[aria-label=次の作品]"),
    ];
    assert.ok(toggle.y + toggle.height <= back.y && back.y === forward.y && back.x < forward.x);
    assert.equal(toggle.x, forward.x, "再生・停止は、次への矢印の真上");
  }
  const place = await top();
  // 2周する。どの周でも、全部の作品が1回ずつ出る。同じ作品は続かない（next が待つ）
  const seen = [await picked()];
  while (seen.length < works.length * 2) {
    await next(seen.at(-1));
    seen.push(await picked());
    assert.equal(await top(), place, "切り替わっても、下の一覧は動かない");
  }
  for (const round of [seen.slice(0, works.length), seen.slice(works.length)])
    assert.deepEqual(round.toSorted(), works.toSorted());
  // 切り替わった直後に押しても、別の作品は開かない
  await next(seen.at(-1));
  await page.locator("#pickup .is-on button").evaluate((b) => b.click());
  assert.ok(await page.isHidden("#player"));
  // カーソルを乗せている間と、キーボードで選んでいる間は止まり、ボタンも再生に変わる
  const toggle = () => page.getAttribute(".pickup-toggle", "aria-label");
  const [PLAY, PAUSE] = ["自動で切り替える", "切り替えを止める"];
  const stateIs = async (state, label, message) =>
    assert.deepEqual([await bar(), await toggle()], [state, label], message);
  await stateIs("running", PAUSE);
  await page.hover("#pickup .is-on h2");
  await stateIs("paused", PLAY);
  await page.hover(".pickup-toggle");
  await stateIs("paused", PLAY, "ボタンの上でも、乗せている間は止まる");
  // 乗せたまま再生を押すと、離れてもう一度乗せるまでは進む
  await page.click(".pickup-toggle");
  await stateIs("running", PAUSE);
  await page.hover("#pickup .is-on h2");
  await stateIs("running", PAUSE);
  await away();
  await stateIs("running", PAUSE);
  await page.hover("#pickup .is-on h2");
  await stateIs("paused", PLAY);
  await away();
  await stateIs("running", PAUSE);
  await page.keyboard.press("Tab");
  while (!(await page.evaluate(() => document.activeElement.matches("#pickup .is-on button"))))
    await page.keyboard.press("Tab");
  assert.equal(await bar(), "paused");
  await page.evaluate(() => document.activeElement.blur());
  assert.equal(await bar(), "running");
  // 遊んで閉じると、同じ作品から続く
  await page.waitForTimeout(400);
  const playing = await picked();
  await page.click("#pickup .is-on button");
  assert.equal(await page.innerText("#player-title"), playing);
  await page.click("#player-close");
  await away();
  assert.equal(await picked(), playing);
  assert.equal(await bar(), "running");
  // 停止ボタンで止まり、もう一度押すと、続きから進む
  // 止めた瞬間は、まだ1コマ進むことがある。止まり切ってから測る
  const filled = () =>
    page.locator(".pickup-bar span").evaluate(async (e) => {
      await e.getAnimations()[0].ready;
      return e.getBoundingClientRect().width / e.parentElement.clientWidth;
    });
  const early = await filled();
  await page.waitForTimeout(300);
  await page.click(".pickup-toggle"); // 乗せて止まっているので、再生になる
  await stateIs("running", PAUSE);
  await page.click(".pickup-toggle");
  await stateIs("paused", PLAY);
  await away();
  await stateIs("paused", PLAY, "停止ボタンで止めたら、離れても進まない");
  const paused = await filled();
  assert.ok(paused > early, "バーは、左から右へ満ちていく");
  await page.waitForTimeout(300);
  assert.equal(await filled(), paused);
  await page.click(".pickup-toggle");
  await stateIs("running", PAUSE);
  assert.ok((await filled()) >= paused);
  // 自分で動かしたら、再生ボタンを押すまで進まない。戻ると、さっきの作品が出る
  await page.click("[aria-label=次の作品]");
  const after = await picked();
  assert.notEqual(after, playing);
  assert.equal(await bar(), "paused");
  assert.equal(await filled(), 0);
  await page.click("[aria-label=前の作品]");
  assert.equal(await picked(), playing);
  await page.click("[aria-label=次の作品]");
  assert.equal(await picked(), after);
  await page.waitForTimeout(2500);
  assert.equal(await bar(), "paused");
  await page.click(".pickup-toggle");
  assert.equal(await bar(), "running");
  // 動きを減らす設定なら、自動では切り替えない
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  assert.equal(await bar(), undefined);
  assert.ok(await page.isDisabled("[aria-label=前の作品]"));
  await page.click("[aria-label=次の作品]");
  assert.notEqual(await picked(), works[0]);
  await page.emulateMedia({ reducedMotion: null });
  await page.reload();
  // 本当に6秒で切り替わる
  await away();
  await page.waitForTimeout(5000);
  assert.equal(await picked(), works[0]);
  await page.waitForTimeout(2000);
  assert.notEqual(await picked(), works[0]);
  console.log("ピックアップ: OK");

  // 絞り込み
  const all = await titles();
  assert.ok(all.includes("りんごキャッチ") && all.includes("ふうせんわり"));
  assert.ok(await page.isHidden("#filter-keys"), "はじめは閉じている");
  await page.click("#filter-open");
  await shot("gallery-filter-open");
  for (const kind of ["space", "shift", "mouse"]) await page.click(`#filter [value=${kind}]`);
  const moveOnly = await titles();
  assert.ok(moveOnly.includes("りんごキャッチ") && !moveOnly.includes("ふうせんわり"));
  assert.match(await page.innerText("#filter-count"), new RegExp(`${moveOnly.length} 本`));
  await shot("gallery-filter");
  await page.click("#filter [value=move]");
  assert.deepEqual(await titles(), []);
  assert.match(await page.innerText("#filter-count"), /ありません/);
  for (const kind of ["move", "space", "shift", "mouse"])
    await page.click(`#filter [value=${kind}]`);
  assert.deepEqual(await titles(), all);
  await page.keyboard.press("Escape");
  assert.ok(await page.isHidden("#filter-keys"), "Esc で閉じる");
  await page.click("#filter-open");
  await page
    .locator("#groups h2")
    .first()
    .click({ position: { x: 600, y: 5 } });
  assert.ok(await page.isHidden("#filter-keys"), "外を押すと閉じる");
  console.log("絞り込み: OK");

  // QRコード: 選んだページの URL が出て、QRコードも変わる
  await page.goto(`${base}/`);
  await page.click('.top a[href="share.html"]');
  await page.waitForURL(/share\.html$/);
  const codes = new Set();
  for (const [name, path] of [
    ["トップページ", "/"],
    ["作る", "/studio/"],
    ["遊ぶ", "/gallery.html"],
  ]) {
    await page.locator("#pages button", { hasText: name }).click();
    assert.equal(await page.innerText("#url"), base + path);
    codes.add(await page.innerHTML("#code"));
    for (const [width, height] of [
      [1280, 800],
      [375, 667],
    ]) {
      await page.setViewportSize({ width, height });
      const box = await page.locator("#code").boundingBox();
      assert.ok(box.width >= 240 && box.y + box.height <= height, "QRコードが画面に収まらない");
      await noOverflow();
      await shot(`share-${width}`);
    }
  }
  assert.equal(codes.size, 3);
  console.log("QRコード: OK");

  // 自信作: 印と「自信作だけ」。はじめの2本を自信作にして確かめる
  await page.route("**/config.js*", (route) => {
    const body = readFileSync(join(dist, "config.js"), "utf8");
    return route.fulfill({
      contentType: "text/javascript",
      body: `${body};GG_SITE.games.forEach((g, i) => (g.favorite = i < 2));`,
    });
  });
  await page.goto(`${base}/gallery.html`);
  assert.equal(await page.locator(".card .favorite").count(), 2);
  assert.equal(await page.locator("#pickup").getByText("ピックアップ・★ 自信作").count(), 2);
  await coversLoaded();
  await shot("gallery-favorites");
  await page.click("#filter-open");
  assert.ok(!(await page.isChecked("#favorites-only input")), "はじめはオフ");
  await page.click("#favorites-only");
  assert.equal((await titles()).length, 2);
  assert.match(await page.innerText("#filter-count"), /^自信作: 2 本/);
  await shot("gallery-favorites-only");
  await page.click("#favorites-only");
  assert.deepEqual(await titles(), all);
  await page.unroute("**/config.js*");
  console.log("自信作: OK");

  // スマホの幅
  await page.setViewportSize({ width: 375, height: 700 });
  await page.goto(`${base}/`);
  await coversLoaded();
  await noOverflow();
  await shot("top-phone");
  await page.goto(`${base}/gallery.html`);
  await coversLoaded();
  await noOverflow();
  await shot("gallery-phone");
  await page.click("#filter-open");
  await noOverflow();
  await page.locator("#filter").scrollIntoViewIfNeeded();
  await shot("gallery-phone-filter");
  await page.click("#filter-open");
  await page.click("#pickup .is-on button");
  await noOverflow();
  // 指のスワイプで選べる
  const swiper = await browser.newPage({
    viewport: { width: 375, height: 700 },
    hasTouch: true,
    isMobile: true,
  });
  await swiper.goto(`${base}/gallery.html`);
  const cdp = await swiper.context().newCDPSession(swiper);
  const touch = (type, ...points) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y]) => ({ x, y })) });
  const state = () =>
    swiper.evaluate(() => [
      document.querySelector("#pickup .is-on h2").textContent,
      document.querySelector(".pickup-bar span").getAnimations()[0].playState,
    ]);
  await touch("touchStart", [300, 200]);
  assert.deepEqual(await state(), [works[0], "paused"], "触れている間は止まる");
  await touch("touchEnd");
  assert.deepEqual(await state(), [works[0], "running"]);
  const swipe = async (from, to) => {
    await touch("touchStart", [from, 200]);
    for (let i = 1; i <= 5; i++) await touch("touchMove", [from + ((to - from) * i) / 5, 202]);
    await touch("touchEnd");
  };
  await swipe(300, 100);
  const [swiped, swipedBar] = await state();
  assert.notEqual(swiped, works[0], "左へのスワイプで次へ");
  assert.equal(swipedBar, "paused");
  await swipe(100, 300);
  assert.deepEqual(await state(), [works[0], "paused"], "右へのスワイプで前へ");
  assert.ok(await swiper.isHidden("#player"));
  await swiper.close();
  assert.deepEqual(problems, []);
  console.log("スマホの幅: OK");

  // タッチの端末: 画面いっぱいに出し、横に持つとゲームを大きく出して、スティックとボタンを重ねる
  const phone = await browser.newPage({
    viewport: { width: 844, height: 340 },
    hasTouch: true,
    isMobile: true,
  });
  await phone.goto(`${base}/gallery.html?play=games/samples/ball-dodge`);
  const inside = phone.frameLocator(".player.full iframe");
  await inside.locator("canvas").waitFor();
  const boxOf = (selector) => inside.locator(selector).boundingBox();
  const layout = async () => ({
    game: await boxOf("canvas"),
    stick: await boxOf(".gg-stick"),
    space: await boxOf(".gg-space"),
  });
  const onScreen = ({ stick, space }) => {
    assert.ok(stick.x >= 0 && stick.x + stick.width < 422);
    assert.ok(space.x > 422 && space.x + space.width <= 844 && space.y + space.height <= 340);
  };
  const wide = await layout();
  onScreen(wide);
  assert.equal(Math.round(wide.game.height), 340, "高さいっぱいに出す");
  for (const box of [wide.stick, wide.space])
    assert.equal(Math.round(box.y + box.height), 340 - 24, "横持ちでは下に寄せる");
  for (const selector of ["#player-close", ".player-settings"]) {
    const box = await phone.locator(selector).boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 844 && box.y + box.height <= wide.stick.y);
  }
  // 画面の小さいスマホでも、高さいっぱいのまま、ボタンが重なる
  await phone.setViewportSize({ width: 667, height: 330 });
  await phone.waitForTimeout(700);
  const small = await layout();
  assert.equal(Math.round(small.game.height), 330);
  assert.ok(small.stick.x + small.stick.width > small.game.x);
  if (process.env.SHOTS) await phone.screenshot({ path: join(process.env.SHOTS, "small.png") });
  // 設定で、ゲームの左右の外に置ける。すぐに変わる
  await phone.setViewportSize({ width: 844, height: 340 });
  await phone.click(".player-settings");
  await phone.check('.touch-settings [value="out"]');
  await phone.click(".touch-settings[open] button");
  await phone.waitForTimeout(700);
  const beside = await layout();
  onScreen(beside);
  assert.ok(beside.stick.x + beside.stick.width <= beside.game.x);
  assert.ok(beside.space.x >= beside.game.x + beside.game.width);
  await phone.click(".player-settings");
  await phone.check('.touch-settings [value="auto"]');
  await phone.click(".touch-settings[open] button");
  // 縦に持ちかえると、ゲームの下に移る
  await phone.setViewportSize({ width: 390, height: 664 });
  await phone.waitForTimeout(500);
  const tall = await layout();
  assert.equal(Math.round(tall.game.width), 390);
  assert.ok(Math.min(tall.stick.y, tall.space.y) >= tall.game.y + tall.game.height);
  // あいている所（案内の下）の、縦のまん中
  const hint = await boxOf(".gg-hint");
  const free = (hint.y + hint.height + 12 + 664) / 2;
  assert.ok(Math.abs(tall.stick.y + tall.stick.height / 2 - free) < 3);
  await phone.click("#player-close");
  assert.ok(await phone.isHidden("#player"));
  // 閉じたら、一覧をまたスクロールできる
  const from = await phone.evaluate(() => scrollY);
  await phone.mouse.wheel(0, from ? -200 : 200);
  await phone.waitForFunction((y) => scrollY !== y, from, { timeout: 3000 });
  // 縦持ちで、スティックだけ・ボタンだけの作品なら、まん中に置く。横持ちでは端のまま
  for (const [title, selector] of [
    ["いん石よけ", ".gg-stick"],
    ["だるまさんがころんだ", ".gg-space"],
  ]) {
    await phone.setViewportSize({ width: 390, height: 664 });
    await phone.locator("#groups .card", { hasText: title }).first().click();
    await inside.locator("canvas").waitFor();
    const center = async () => {
      const box = await boxOf(selector);
      return box.x + box.width / 2;
    };
    assert.ok(Math.abs((await center()) - 195) < 2, `${title}: まん中にない`);
    if (process.env.SHOTS)
      await phone.screenshot({ path: join(process.env.SHOTS, `phone${selector}.png`) });
    await phone.setViewportSize({ width: 844, height: 340 });
    await phone.waitForTimeout(300);
    assert.ok(Math.abs((await center()) - 422) > 300, `${title}: 横持ちで端にない`);
    await phone.click("#player-close");
  }
  // 作品を選ぶと、ブラウザの枠も消した全画面になる。全画面だけ抜けても、ボタンで戻れる。閉じると元に戻る
  const isFull = () => phone.evaluate(() => document.fullscreenElement?.id ?? "");
  await phone.locator("#groups .card", { hasText: "ボールよけ" }).first().click();
  await phone.waitForFunction(() => document.fullscreenElement?.id === "player");
  // 全画面になった知らせ（fullscreenchange）は、少し遅れて届く
  await phone.locator(".player-fullscreen").waitFor({ state: "hidden" });
  await phone.evaluate(() => document.exitFullscreen());
  await phone.click(".player-fullscreen");
  await phone.waitForFunction(() => document.fullscreenElement?.id === "player");
  await phone.click(".player-settings");
  assert.ok(await phone.isVisible('.touch-settings [name="lock"]'), "全画面でも設定が開く");
  await phone.click(".touch-settings[open] button");
  await phone.click("#player-close");
  await phone.waitForFunction(() => !document.fullscreenElement);
  assert.equal(await isFull(), "");
  // 全画面にできない iPhone では、ホーム画面から開く方法を出す
  await phone.addInitScript(() =>
    Object.defineProperty(document, "fullscreenEnabled", { value: false }),
  );
  await phone.goto(`${base}/gallery.html?play=games/samples/ball-dodge`);
  await inside.locator("canvas").waitFor();
  const full = await phone.locator(".player-fullscreen").boundingBox();
  const stickTop = (await boxOf(".gg-stick")).y;
  assert.ok(full.y + full.height <= stickTop, "全画面のボタンがスティックに重なっている");
  if (process.env.SHOTS) await phone.screenshot({ path: join(process.env.SHOTS, "iphone.png") });
  await phone.click(".player-fullscreen");
  await phone.locator(".touch-settings[open] li", { hasText: "ホーム画面に追加" }).waitFor();
  if (process.env.SHOTS) await phone.screenshot({ path: join(process.env.SHOTS, "howto.png") });
  await phone.click(".touch-settings[open] button");
  await phone.setViewportSize({ width: 390, height: 664 });
  if (process.env.SHOTS) await phone.screenshot({ path: join(process.env.SHOTS, "iphone-p.png") });
  // カメラの切り欠きの余白がある iPhone の横持ちでも、右のボタンが画面の外に出ない（taka01 の写真で見つかった）
  const insets = await phone.context().newCDPSession(phone);
  await insets.send("Emulation.setSafeAreaInsetsOverride", {
    insets: { left: 47, right: 47, bottom: 21 },
  });
  await phone.setViewportSize({ width: 844, height: 280 });
  await phone.waitForTimeout(700);
  const notch = await layout();
  // 枠が残って横に細長い画面では、「おまかせ」は外に置く。ゲームは小さくならない
  assert.equal(Math.round(notch.game.height), 280);
  assert.ok(notch.stick.x + notch.stick.width <= notch.game.x, "スティックが重なっている");
  assert.ok(notch.space.x >= notch.game.x + notch.game.width, "ボタンが重なっている");
  assert.ok(notch.stick.x >= 47, "スティックが切り欠きにかかる");
  assert.ok(notch.space.x + notch.space.width <= 844 - 47, "ボタンが右にはみ出している");
  assert.ok(Math.abs(notch.game.x + notch.game.width / 2 - 422) < 1, "ゲームがまん中にない");
  if (process.env.SHOTS) await phone.screenshot({ path: join(process.env.SHOTS, "notch.png") });
  const manifest = await (await phone.request.get(`${base}/gallery.webmanifest`)).json();
  for (const file of [manifest.start_url, ...manifest.icons.map((icon) => icon.src)])
    assert.equal((await phone.request.get(`${base}/${file}`)).status(), 200, file);
  await phone.close();
  console.log("スマホのスティックとボタン: OK");
} catch (err) {
  console.error(problems);
  throw err;
} finally {
  await browser.close();
  server.close();
}
