// 制作ページを、スマホの大きさの画面で確かめる（npm run test:browser。先に npm run build）
//   ・画面は1つずつ。下のメニューで切り替える
//   ・「作る」の下に、コピー・AIを開く・貼り付けて実行がいつもある。貼り付けると「遊ぶ」に移る
//   ・横にはみ出さない
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { openBrowser, until } from "./studio-page.mjs";

const AUTHOR = "2026-maple-otter";
const game = (title, id, body = "") => `GG.defineGame({
  api: 1,
  gameId: "${id}",
  meta: { title: "${title}", slug: "test", ver: 1, author: "${AUTHOR}" },
  controls: { move: "移動", space: "ジャンプ" },
  timeLimit: 30,
  setup() {${body}},
});`;
const data = {
  projects: [
    { key: "p1", updatedAt: 2, gameId: "k7q2xm4p", code: game("作品いち", "k7q2xm4p") },
    { key: "p2", updatedAt: 1, gameId: "m3q2xm4p", code: game("作品に", "m3q2xm4p") },
  ],
  settings: { memberId: AUTHOR, studentId: "A26123", lastProject: "p1" },
};
const PHONE = { viewport: { width: 390, height: 664 }, hasTouch: true, isMobile: true };
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

const browser = await openBrowser();
let studio;
try {
  studio = await browser.openStudio({ ...data, device: PHONE });
  const { page, errors } = studio;
  const shot = async (name) => {
    if (shots) await page.screenshot({ path: join(shots, `phone-${name}.png`) });
  };
  const nav = (name) => page.locator("#phone-nav button", { hasText: name });
  const now = () => page.locator('#phone-nav [aria-current="page"]').innerText();
  const shown = (selector) => page.locator(selector).isVisible();

  // 作品が2つ以上あれば、一覧から始まる。作品が動き出しても「遊ぶ」に移らない
  await studio.playing();
  assert.match(await now(), /作品/);
  assert.ok(await shown("#project-list"));
  assert.ok(!(await shown("#stage")), "遊ぶ画面は、まだ出さない");
  assert.equal(await page.innerText("#phone-title"), "作品いち");

  // 下のメニューで1つずつ切り替わり、どの画面も横にはみ出さない
  for (const [name, inside] of [
    ["作品", "#tab-projects"],
    ["作る", "#tab-prompt"],
    ["遊ぶ", "#stage"],
    ["素材", "#tab-library"],
    ["提出", "#tab-submit"],
  ]) {
    await nav(name).tap();
    assert.match(await now(), new RegExp(name));
    for (const pane of ["#tab-projects", "#tab-prompt", "#stage", "#tab-library", "#tab-submit"])
      assert.equal(await shown(pane), pane === inside, `${name} のとき ${pane}`);
    assert.equal(await page.evaluate(() => scrollY), 0, "上から見せる");
    const wide = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.equal(wide, 390, `${name} が横にはみ出している`);
    if (inside === "#stage") {
      // 隠れているあいだに始まったゲームも、見せたら枠いっぱいに出る
      const canvas = page.frameLocator("#stage iframe").locator("canvas");
      await until(async () => (await canvas.boundingBox())?.width >= 350, "ゲームの大きさ");
      await page.waitForTimeout(shots ? 800 : 0);
    }
    await shot(name);
  }

  // 「作る」: 3つのボタンが、画面を動かしても下に並んでいる
  await nav("作る").tap();
  await page.selectOption("#phone-purpose", "bug");
  const buttons = ["#phone-copy", "#phone-ai", "#phone-paste"];
  const places = () =>
    Promise.all(buttons.map(async (id) => page.locator(id).boundingBox())).then((boxes) =>
      boxes.map(({ x, y, width, height }) => [x, y, width, height].map(Math.round)),
    );
  const before = await places();
  const navTop = (await page.locator("#phone-nav").boundingBox()).y;
  for (const [x, y, width, height] of before)
    assert.ok(x >= 0 && x + width <= 390 && height >= 44 && y + height <= navTop);
  await page.evaluate(() => window.scrollTo(0, 9999));
  assert.deepEqual(await places(), before);
  await page.evaluate(() => window.scrollTo(0, 0));

  // コピーの知らせは、数秒だけ、ボタンの上に出る。ほかのものは動かない
  await page.fill("#pf-bug-problem", "壁にめりこむ");
  const { y: formY } = await page.locator("#purpose-form").boundingBox();
  await page.tap("#phone-copy");
  const toast = page.locator("[data-ui=toast]", { hasText: "コピーしました" });
  await toast.waitFor();
  const told = await toast.boundingBox();
  assert.ok(told.y > 332 && told.y + told.height <= before[0][1], "ボタンにも中身にも重ねない");
  assert.equal((await page.locator("#purpose-form").boundingBox()).y, formY);
  assert.deepEqual(await places(), before);
  await shot("copied");
  await toast.waitFor({ state: "detached" });

  // 「AIを開く」は、上に開く
  await page.tap("#phone-ai summary");
  const menu = await page.locator("#phone-ai div").boundingBox();
  assert.ok(menu.x >= 0 && menu.x + menu.width <= 390 && menu.y + menu.height <= before[1][1]);
  await page.tap("h2:visible");

  // 貼り付けると、「遊ぶ」に移って動き出す
  await studio.paste(game("新しい題", "k7q2xm4p", " this.n = 2; "), "#phone-paste");
  await until(async () => /遊ぶ/.test(await now()), "遊ぶに移る");
  await studio.playing();
  await until(async () => (await studio.code()).includes("this.n = 2"), "コードが入る");

  assert.deepEqual(errors, []); // このあとは、わざとエラーを出す

  // エラーで止まったら、「修正依頼をコピー」のある画面に移る
  await nav("作る").tap();
  await studio.paste(game("新しい題", "k7q2xm4p", " (; "), "#phone-paste");
  await page.locator("#copy-error").waitFor();
  await shot("error");

  // 横に持っても、ボタンとメニューのほかに、中身の見える高さが残る
  await page.setViewportSize({ width: 844, height: 340 });
  const top = (await page.locator("#phone-actions").boundingBox()).y;
  assert.ok(top >= 230, `中身の高さ ${top}`);
  await shot("land");

  // PC の幅では、下のメニューを出さず、左右に並べる
  await page.setViewportSize({ width: 1280, height: 800 });
  assert.ok(!(await shown("#phone-nav")) && !(await shown("#phone-actions")));
  assert.ok((await shown("#stage")) && (await shown("#tab-prompt")));
  console.log("スマホの幅の制作ページ: OK");
} catch (err) {
  console.error(err);
  await studio?.fail();
  process.exitCode = 1;
} finally {
  await browser.close();
}
