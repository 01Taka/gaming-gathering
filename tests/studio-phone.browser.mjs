// 制作ページを、スマホの大きさの画面で確かめる（npm run test:browser。先に npm run build）
//   ・画面は1つずつ。下のメニューで切り替える
//   ・「作る」の下に、次に押すボタン（コピーか貼り付け）がいつもある。貼り付けると「遊ぶ」に移り、スティック付きで遊べる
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
  setup(g) {${body}},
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
  const saved = () =>
    until(async () => /保存しました/.test(await page.textContent("#save-status")), "保存");
  const shown = (selector) => page.locator(selector).isVisible();

  // 作品が2つ以上あれば、一覧から始まる。作品が動き出しても「遊ぶ」に移らない
  await studio.playing();
  assert.match(await now(), /作品/);
  assert.ok(await shown("#project-list"));
  assert.ok(!(await shown("#stage")), "遊ぶ画面は、まだ出さない");
  assert.equal(await page.innerText("#phone-title"), "作品いち");

  // カードのどこを押しても開き、「作る」に移る
  await page.locator("#project-list li").nth(1).locator(".note").tap();
  await until(async () => (await page.innerText("#phone-title")) === "作品に", "作品が開く");
  assert.match(await now(), /作る/);
  await nav("作品").tap();
  await page.locator("#project-list li").nth(0).locator("img, .aspect-video").first().tap();
  await until(async () => (await page.innerText("#phone-title")) === "作品いち", "作品が開く");
  await studio.playing();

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
    // 指で押せる大きさで、押しても iPhone で拡大されない（文字が 16px 以上）
    const hard = await page.evaluate(() =>
      [...document.querySelectorAll("button, select, textarea, input:not([type=checkbox])")]
        .filter((el) => el.checkVisibility() && el.getBoundingClientRect().width > 2)
        .filter((el) => {
          const typed = !el.matches("button, #code");
          return (
            el.getBoundingClientRect().height < 39 ||
            (typed && parseFloat(getComputedStyle(el).fontSize) < 16)
          );
        })
        .map((el) => el.id || el.textContent),
    );
    assert.deepEqual(hard, [], `${name} に押しにくいものがある`);
    await shot(name);
  }

  // 素材を間違えて取り込んでも、選ぶ画面の中で戻せる
  await nav("素材").tap();
  await page.tap("#open-picker");
  const asset = page.locator("#lib-list li").first();
  await asset.getByLabel("この作品に取り込む").tap();
  await asset.getByLabel("取り込みをやめる").tap();
  await asset.getByLabel("この作品に取り込む").waitFor();
  await page.tap("#picker-close");
  assert.ok(!(await shown("#asset-pending")), "変更が残らない");

  // 「作る」の下には、次に押すボタンだけがある。「AIを開く」は中身のいちばん下で、いっしょに動く
  await nav("作る").tap();
  // 「変えたい・足したい」では、チャットの答えを貼り付けるだけ
  assert.equal(await page.inputValue("#phone-purpose"), "chat");
  assert.ok((await shown("#chat-guide")) && (await shown("#phone-paste")));
  assert.ok(!(await shown("#phone-copy")));
  // 例は、同じ場所で順番に替わる（見えているのは、いつも1つまで）
  const examples = () =>
    page
      .locator(".chat-example")
      .evaluateAll((all) => all.map((el) => getComputedStyle(el).visibility === "visible"));
  await until(async () => (await examples())[0], "1つめの例");
  await until(async () => (await examples())[1], "2つめの例");
  assert.equal((await examples()).filter(Boolean).length, 1);
  await page.selectOption("#phone-purpose", "bug");
  const place = async (id) => {
    const { x, y, width, height } = await page.locator(id).boundingBox();
    return [x, y, width, height].map(Math.round);
  };
  const before = await place("#phone-copy");
  const navTop = (await page.locator("#phone-nav").boundingBox()).y;
  assert.ok(before[2] >= 340 && before[3] >= 44 && before[1] + before[3] <= navTop);
  assert.ok(!(await shown("#phone-paste")));
  const aiTop = (await place("#phone-ai"))[1];
  await page.evaluate(() => window.scrollTo(0, 9999));
  assert.deepEqual(await place("#phone-copy"), before);
  const ai = await place("#phone-ai");
  assert.ok(ai[1] < aiTop && ai[1] + ai[3] <= before[1], "最後まで動かすと見える");
  await page.tap("#phone-ai summary");
  const menu = await page.locator("#phone-ai div").boundingBox();
  assert.ok(menu.x >= 0 && menu.x + menu.width <= 390 && menu.y + menu.height <= ai[1]);
  await page.tap("#phone-ai summary");
  await page.evaluate(() => window.scrollTo(0, 0));

  // コピーの知らせは、数秒だけ、ボタンの上に出る。ほかのものは動かない
  await page.fill("#pf-bug-problem", "壁にめりこむ");
  const { y: formY } = await page.locator("#purpose-form").boundingBox();
  await page.tap("#phone-copy");
  const toast = page.locator("[data-ui=toast]", { hasText: "コピーしました" });
  await toast.waitFor();
  const told = await toast.boundingBox();
  assert.ok(told.y > 332 && told.y + told.height <= before[1], "ボタンにも中身にも重ねない");
  assert.equal((await page.locator("#purpose-form").boundingBox()).y, formY);
  // 次に押すボタンが、貼り付けに替わる（コピーもできる）
  assert.ok((await shown("#phone-paste")) && (await shown("#phone-copy")));
  assert.equal((await place("#phone-paste"))[1], before[1]);
  await shot("copied");
  await toast.waitFor({ state: "detached" });

  // 読み込み直しても、同じ画面で、書いた文章も次に押すボタンもそのまま
  await saved();
  await page.reload();
  await studio.playing();
  assert.match(await now(), /作る/);
  assert.equal(await page.inputValue("#pf-bug-problem"), "壁にめりこむ");
  assert.ok(await shown("#phone-paste"));
  // まだ作品になっていない新しい作品にも戻る
  await nav("作品").tap();
  await page.tap("#new-project");
  await until(async () => /作る/.test(await now()), "新しい作品");
  await page.reload();
  await until(async () => /作る/.test(await now()), "作るに戻る");
  assert.equal(await page.innerText("#phone-title"), "制作ページ");
  // 時間がたっていたら、いつもどおり一覧から
  await nav("作品").tap();
  await page.locator("#project-list li").nth(0).locator("img, .aspect-video").first().tap();
  await until(async () => /作る/.test(await now()), "作品を開く");
  await page.evaluate(() => {
    const place = JSON.parse(localStorage.getItem("gg-studio-place"));
    // 離れるときに書き直されないよう、読み込み直してから使う
    sessionStorage.setItem("old", JSON.stringify({ ...place, at: place.at - 7 * 3600 * 1000 }));
  });
  await page.addInitScript(() => {
    if (window !== top) return; // ゲームの枠では使えない
    const old = sessionStorage.getItem("old");
    if (old) localStorage.setItem("gg-studio-place", old);
    sessionStorage.removeItem("old");
  });
  await page.reload();
  await studio.playing();
  assert.match(await now(), /作品/);
  await nav("作る").tap();

  // 貼り付けると「遊ぶ」に移り、「▶ 遊ぶ」で、スティック付きで画面いっぱいに出る
  await studio.paste(
    game(
      "新しい題",
      "k7q2xm4p",
      " this.n = 2; g.add.box({ x: 100, y: 360, w: 200, h: 200 }).vx = 60; ",
    ),
    "#phone-paste",
  );
  await until(async () => /遊ぶ/.test(await now()), "遊ぶに移る");
  await studio.playing();
  await until(async () => (await studio.code()).includes("this.n = 2"), "コードが入る");
  const full = () => page.locator("#player.full").isVisible();
  assert.ok(!(await full()));
  await page.tap("#play-open");
  assert.ok(await full());
  const inGame = page.frameLocator("#stage iframe");
  await inGame.locator(".gg-stick").waitFor();
  const canvas = inGame.locator("canvas");
  await until(async () => (await canvas.boundingBox())?.width >= 380, "ゲームの大きさ");
  await page.waitForTimeout(500);
  await shot("title");

  const frame = await (await page.locator("#stage iframe").elementHandle()).contentFrame();
  const state = () => frame.evaluate(() => window.GG.snapshot());
  await canvas.tap();
  await until(async () => (await state()).phase === "play", "始まる");
  await page.waitForTimeout(300);
  await shot("play");
  await page.setViewportSize({ width: 844, height: 340 });
  await page.waitForTimeout(500);
  await shot("play-land");
  await page.setViewportSize(PHONE.viewport);
  // 「作る」に移っても、止まった場面を「今の画面の状態を取り込む」で取り込める
  await page.tap("#player-make");
  await until(async () => /作る/.test(await now()), "作るに移る");
  assert.ok(!(await full()));
  await page.selectOption("#phone-purpose", "bug");
  await page.getByText("今の画面の状態を取り込む").tap();
  await page.locator("[data-ui=toast]", { hasText: "取り込みました" }).waitFor();
  assert.match(await page.textContent("#prompt-preview"), /残り|時間|画面/);

  // 閉じているあいだは止まり、開くと同じ場面から続く
  await page.waitForTimeout(200);
  const stopped = await state();
  await page.waitForTimeout(600);
  assert.deepEqual(await state(), stopped);
  await nav("遊ぶ").tap();
  await shot("closed");
  await page.tap("#play-open");
  assert.ok(await full());
  await until(async () => JSON.stringify(await state()) !== JSON.stringify(stopped), "続きが動く");
  assert.equal((await state()).phase, "play");

  // 操作の設定は、ギャラリーと同じもの。画面のまん中に出て、変えても読み込み直さない
  await page.tap(".player-settings");
  const box = await page.locator(".touch-settings[open]").boundingBox();
  assert.ok(Math.abs(box.x + box.width / 2 - 195) < 2 && box.y > 20, JSON.stringify(box));
  await page.tap('.touch-settings [value="out"]');
  await shot("settings");
  await page.tap(".touch-settings[open] button");
  await page.tap("#player-close");
  assert.ok(!(await full()));
  assert.equal((await state()).phase, "play");

  // 途中で閉じたので、その場面が最初のサムネイルになっている。少しだけ遊んでまた閉じても、増えない
  assert.ok(await shown("#thumb-dot"));
  await page.tap('[data-view="thumb"]');
  assert.ok((await shown("#cover-image")) && !(await shown("#thumb-dot")));
  assert.equal(await page.locator("#cover-past li").count(), 1);
  await page.tap('[data-view="game"]');
  const from = (await state()).time;
  await page.tap("#play-open");
  // 混んだ機械ではゲームがゆっくり進むので、ゲームの時間で3秒たつまで待つ
  await until(async () => (await state()).time > from + 3.2, "3秒遊ぶ");
  await page.tap("#player-close");
  await page.locator("#thumb-dot").waitFor();
  await page.tap('[data-view="thumb"]');
  assert.equal(await page.locator("#cover-past li").count(), 2, "候補に足す");
  await shot("cover");
  await page.tap('[data-view="game"]');
  await page.tap("#play-open");
  await page.waitForTimeout(300);
  await page.tap("#player-close");
  await page.waitForTimeout(300);
  assert.ok(!(await shown("#thumb-dot")));

  // 「自動で撮る」がオフなら、長く遊んで閉じても足さない
  await page.tap('[data-view="thumb"]');
  await page.uncheck("#cover-auto");
  await page.tap('[data-view="game"]');
  await page.tap("#play-open");
  await page.waitForTimeout(4000);
  await page.tap("#player-close");
  await page.waitForTimeout(500);
  assert.equal(await page.locator("#cover-past li").count(), 2);

  assert.deepEqual(errors, []); // このあとは、わざとエラーを出す

  // エラーで止まったら、その場で修正依頼をコピーして、貼り付け直せる。「作る」には何も足さない
  await nav("遊ぶ").tap();
  await studio.paste(game("新しい題", "k7q2xm4p", " (; "), "#paste-run");
  await page.locator("#copy-error").waitFor();
  assert.match(await now(), /遊ぶ/);
  await page.tap("#run"); // 大きい画面で遊んでいる途中でも、同じものが出る
  await page.locator("#player.full #copy-error").waitFor();
  await shot("error");
  // コピーすると、貼り付けが横に出る。閉じても同じで、上の「貼り付けて実行」は押せない
  assert.ok(!(await shown("#error-paste")));
  await page.tap("#copy-error");
  assert.equal((await place("#error-paste"))[1], (await place("#copy-error"))[1]);
  await page.tap("#error-ai summary");
  const sites = await page.locator("#error-ai div").boundingBox();
  assert.ok(sites.x >= 0 && sites.x + sites.width <= 390, "AIを開くの中身が切れない");
  await page.tap("#error-ai summary");
  await shot("error-copied");
  await page.tap("#player-close");
  assert.ok((await shown("#error-paste")) && (await page.isDisabled("#paste-run")));
  // AI のアプリから戻ったときに読み込み直しになっても、同じ所から貼り付けられる
  await saved();
  await page.reload();
  await page.locator("#error-paste").waitFor();
  assert.match(await now(), /遊ぶ/);
  await shot("error-closed");
  await nav("作る").tap();
  assert.ok(!(await shown("#error-box")));
  // 止まる作品でも、「作る」に戻ったら、エラーが出ても移らない
  await page.reload();
  await page.locator("#error-box").waitFor({ state: "attached" });
  assert.match(await now(), /作る/);
  await nav("遊ぶ").tap();
  await studio.paste(game("新しい題", "k7q2xm4p", " this.n = 3; "), "#error-paste");
  await studio.playing();
  assert.ok(await page.isEnabled("#paste-run"));
  assert.ok((await shown("#play-open")) && !(await shown("#error-box")));
  await nav("作る").tap();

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
