// 「ゲームがバグった」に付く、直前10秒の記録を確かめる（npm run test:browser。先に npm run build）
//   ・隠れている敵・ない名前の音・処理の遅れに気づく
//   ・ゲームの外を押した瞬間の記録が残り、離れたあとに進んだ分では替わらない
//   ・ヒットストップと、結果画面の文字（ゲームの状態を見る仕組みが同じなので、ここで確かめる）
//   ・戻って遊ぶと、次に離れた瞬間の記録に替わる。動かし直すと消える
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { openBrowser, until } from "./studio-page.mjs";

const AUTHOR = "2026-maple-otter";
const game = (body, timeLimit = 60) => `GG.defineGame({
  api: 1,
  gameId: "k7q2xm4p",
  meta: { title: "作品いち", slug: "test", ver: 1, author: "${AUTHOR}" },
  controls: { space: "ジャンプ" },
  timeLimit: ${timeLimit},
  ${body}
});`;
const HIDDEN = game(`setup(g) {
    g.music.play("bgm-nothing");
    g.add.box({ x: 640, y: 360, w: 1280, h: 720, color: "#224466", layer: 50 });
    this.cat = g.add.emoji({ x: 700, y: 400, emoji: "🐱", size: 64, layer: 60 });
    this.enemies = [];
    g.every(1, () => {
      const e = g.add.emoji({ x: 900, y: 400, emoji: "👾", size: 64, layer: 20 });
      e.vx = -300;
      this.enemies.push(e);
    });
  },
  update(g) {
    for (const e of this.enemies) if (g.hit(e, this.cat)) { g.sound.play("damage"); e.destroy(); }
  },`);
// ライブラリに BGM はまだないので、効果音を曲として鳴らす
const SLOW =
  game(`setup(g) { g.music.play("se-interface-back-1"); g.every(0.5, () => g.sound.play("click")); },
  update(g) { const t = performance.now(); while (performance.now() - t < 80) {} },`);
const SHORT = game(`setup(g) { g.wait(1, () => g.end({ cleared: true, stars: 2 })); },`);
// ヒットストップを続けて呼んでも、時間切れで終わる。止まっている間に押したキーも数える
const STOPS = game(
  `setup(g) {
    this.presses = 0;
    this.box = g.add.box({ x: 100, y: 200, w: 40, h: 40, layer: 20 });
    this.box.vx = 1000;
    this.count = g.add.text({ x: 640, y: 500, text: "0", layer: 50 });
  },
  update(g) {
    if (g.input.pressed("space")) this.count.text = String(++this.presses);
    g.hitStop(0.3);
  },
  onTimeUp(g) {
    g.end({ cleared: true, stars: 3, heading: "合格！", score: "8001点", message: "峠の王者" });
  },`,
  8,
);

const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const browser = await openBrowser();

/** 作品を開いて、「ゲームがバグった」を選んでから、ゲームを始める */
async function open(code) {
  const studio = await browser.openStudio({
    projects: [{ key: "p1", updatedAt: 1, gameId: "k7q2xm4p", code }],
    settings: { memberId: AUTHOR, studentId: "A26123", lastProject: "p1" },
  });
  const { page } = studio;
  await studio.playing();
  await page.click('[data-tab="prompt"]');
  await page.click('[data-purpose="bug"]');
  const frame = page.frames().find((f) => f.url().includes("play.html"));
  const state = () => frame.evaluate(() => window.GG?.snapshot() ?? { phase: "loading" });
  const box = page.locator("#play-record");
  const outside = () => page.locator("#tab-prompt h2").first().click();
  assert.match(await box.innerText(), /まだありません/);
  return {
    ...studio,
    state,
    box,
    outside,
    prompt: () => page.textContent("#prompt-preview"),
    taken: () => until(async () => /自動で付けました/.test(await box.innerText()), "記録が付く"),
    async start() {
      await until(async () => (await state()).phase === "title", "タイトル");
      // 描画が遅いと、1回のクリックでは始まらないことがある
      await until(async () => {
        if ((await state()).phase !== "title") return true;
        await page.locator("#stage iframe").click();
        return false;
      }, "タイトルから進む");
      await until(async () => (await state()).phase === "play", "始まる", 40000);
    },
    time: (sec) => until(async () => (await state()).time >= sec, `${sec} 秒`, 40000),
  };
}

async function hidden() {
  const s = await open(HIDDEN);
  const { page } = s;
  await s.start();
  await page.keyboard.press("Space", { delay: 300 });
  await s.time(2.5);
  await s.outside();
  await s.taken();
  await page.fill("#pf-bug-problem", "敵が出てこないのに、ダメージを受ける");
  const text = await s.prompt();
  assert.match(text, /## 起きたこと\n\n敵が出てこないのに/);
  assert.match(text, /- 絵文字 👾: 四角（#224466）（layer 50）の下に隠れています/);
  assert.match(text, /- 効果音「damage」は、その名前の音がないので鳴っていません/);
  assert.match(text, /- BGM「bgm-nothing」は、その名前の音がない/);
  assert.match(text, /開始前（カウントダウン中） BGM「bgm-nothing」（鳴っていない）/);
  // 描画が遅いと、実際の時間も書かれる
  assert.match(text, /\d秒(?:（実際は [\d.]+秒）)? 絵文字 👾 を作った 位置\(900, 400\) layer 20/);
  assert.match(text, /\d秒(?:（実際は [\d.]+秒）)? 絵文字 👾 と 絵文字 🐱 が当たった/);
  assert.match(text, /\d秒(?:（実際は [\d.]+秒）)? 絵文字 👾 が消えた/);
  assert.match(text, /\d秒(?:（実際は [\d.]+秒）)? スペースを押した/);
  assert.match(text, /プログラミング初心者です/);
  if (shots) await page.screenshot({ path: join(shots, "bug.png") });

  // 離れたあとに進んでも、替わらない。「取り直す」で戻って遊ぶと、次に離れたときのものに替わる
  await s.time(4.5);
  assert.equal(await s.prompt(), text);
  await s.box.getByRole("button", { name: "取り直す" }).click();
  await page.keyboard.press("Space", { delay: 300 });
  await s.outside();
  await until(async () => (await s.prompt()) !== text, "取り直す");
  // クリアは書いた文章だけを消す。動かし直すと、前のコードの記録は消える
  await page.click("#clear-form");
  await page.locator("#choice-dialog").getByRole("button", { name: "すべて消す" }).click();
  assert.equal(await page.inputValue("#pf-bug-problem"), "");
  await s.taken();
  await page.getByRole("button", { name: "最初から" }).click();
  await until(async () => /まだありません/.test(await s.box.innerText()), "記録が消える");
  assert.ok(!(await s.prompt()).includes("直前10秒"));
  assert.deepEqual(s.errors, []);
  await s.close();
  console.log("隠れた敵・離れた瞬間: OK");
}

async function slow() {
  const s = await open(SLOW);
  await s.start();
  await s.time(2);
  await s.outside();
  await s.taken();
  const text = await s.prompt();
  assert.match(text, /ゲームの時計.*実際の時間より [\d.]+ 秒遅れている/);
  assert.match(text, /\d秒（実際は [\d.]+秒） 効果音「click」を鳴らした/);
  assert.match(text, /開始前（カウントダウン中） BGM「se-interface-back-1」を鳴らし始めた/);
  assert.ok(!text.includes("鳴っていません"));
  assert.deepEqual(s.errors, []);
  await s.close();
  console.log("処理の遅れ: OK");
}

async function stops() {
  const s = await open(STOPS);
  const { page } = s;
  await s.start();
  await s.time(1);
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press("Space", { delay: 100 });
    await page.waitForTimeout(400);
  }
  const { objects } = await s.state();
  assert.ok(
    objects.some((o) => /「5」/.test(o.label)),
    JSON.stringify(objects),
  );
  const box = objects.find((o) => /四角/.test(o.label));
  assert.ok(box.x < 200, `止まっている（${box.x}）`);
  await until(async () => (await s.state()).phase === "result", "時間切れで終わる", 40000);
  await page.waitForTimeout(1800);
  if (shots) await page.locator("#stage iframe").screenshot({ path: join(shots, "result.png") });
  assert.deepEqual(s.errors, []);
  await s.close();
  console.log("ヒットストップ・結果画面の文字: OK");
}

async function short() {
  const s = await open(SHORT);
  await s.start();
  await s.taken(); // 離れなくても、終わった瞬間に付く
  assert.match(await s.prompt(), /ゲームが終わった（クリア・星2）/);
  assert.deepEqual(s.errors, []);
  await s.close();
  console.log("遊び終わり: OK");
}

try {
  await hidden();
  await slow();
  await short();
  await stops();
} finally {
  await browser.close();
}
