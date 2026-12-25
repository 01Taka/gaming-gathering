// 制作ページの、作品と版の流れを本物のブラウザで確かめる（npm run test:browser。先に npm run build）
//   ・ほかの作品のコードを貼ったとき: やめる・取り込む・その作品を開く・新しい作品にする
//   ・前の版を試しに遊ぶ。バグのある版に印が付く
//   ・AI の「できない」答えと、メッセージ
//   ・エラーの行を見る
//   ・作品の削除（Enter や Esc では消えない）
//   ・提出の結果: 問い合わせだけの失敗は開き直すと直る。断られた出し直しは、前の結果を消さない
//   ・提出のあとに変更すると、最新は提出済みでないと分かる
//   ・自信作を選ぶ（数の上限、付け替え、断られたとき）
//   ・メンバーIDの切り替え（作品はIDごと。ほかのIDの作品を開くときは聞く）
//   ・提出した作品の、選んだものだけの移動と、合言葉
import assert from "node:assert/strict";
import { join } from "node:path";

import { choose, openBrowser, until } from "./studio-page.mjs";

const OLD_ID = "2026-maple-otter";
const [A, B, NEW] = ["k7q2xm4p", "m3q2xm4p", "z9q2xm4p"];
const game = (title, id, n, author = OLD_ID) => `GG.defineGame({
  api: 1,
  gameId: "${id}",
  meta: { title: "${title}", slug: "test", ver: 1, author: "${author}" },
  controls: { move: "移動" },
  timeLimit: 30,
  setup() {
    this.n = ${n};
  },
});`;
/** 1秒で終わる作品にする */
const short = (code) =>
  code.replace(
    "setup()",
    "update(g) {\n    if (g.time >= 1) g.end({ cleared: false, stars: 0 });\n  },\n  setup()",
  );
const settings = { memberId: OLD_ID, studentId: "A26123", lastProject: "p1" };
const works = () => [
  { key: "p1", updatedAt: 2, gameId: A, code: game("作品いち", A, 1), cover: true },
  { key: "p2", updatedAt: 1, gameId: B, code: game("作品に", B, 1), cover: true },
];

/** 作品の鍵で提出してある作品 */
const submitted = (titles) =>
  works().map((p, i) => ({
    ...p,
    code: game(titles[i], p.gameId, 1),
    submitKey: "a".repeat(64),
    submittedAs: { memberId: OLD_ID, gameId: p.gameId },
  }));

/** 右上の表示から、メンバーIDを取り出す */
const memberIn = (badge) => /メンバーID: ([a-z0-9-]+)/.exec(badge)[1];
/** 右上から学籍番号を入れ直す */
async function changeId(page, studentId) {
  await page.click("#student-badge");
  await page.fill("#student-dialog-input", studentId);
  await page.locator("#student-dialog-preview").getByText("メンバーID:").waitFor();
  await page.click("#student-dialog-ok");
  await page.locator("#other-projects").waitFor();
}
/** 「ほかのIDの作品」を開いて（閉じていれば）作品を押し、「ゲームの作者を（今のID）に変える」を選ぶ。出ていた文章を返す */
const moveIn = (page) => async (title) => {
  const others = page.locator("#other-projects");
  if ((await others.getAttribute("open")) === null) await others.locator("summary").click();
  await others.locator("li", { hasText: title }).click();
  return choose(
    page,
    `ゲームの作者を ${memberIn(await page.innerText("#student-badge"))} に変える`,
  );
};
const shot = async (page, name) =>
  process.env.SHOTS && page.screenshot({ path: join(process.env.SHOTS, `${name}.png`) });

/** 中継に届いた移動の依頼。「断る」は、はじめの返事で断る */
const moves = [];
/** 中継に届いた自信作の付け替え */
const picks = [];
const browser = await openBrowser({
  onRelay(body) {
    if (body.ticket === "t0000ng") return { ok: true, state: "ng", message: "2 本までです。" };
    if (body.action === "favorite") {
      picks.push(body);
      return { ok: true, ticket: body.works.length > 2 ? "t0000ng" : "t000003" };
    }
    if (body.ticket === "t000002")
      return { ok: true, state: "ok", message: "先輩が確かめてから変わります。", prUrl: "" };
    if (body.action === "status") return { ok: true, state: "ok", message: "", prUrl: "" };
    if (body.action === "submit" && body.title === "届く")
      return { ok: true, ticket: body.ticket, cover: true };
    if (body.action === "submit")
      return { ok: false, code: "passphrase", message: "提出には、サークルの合言葉が必要です" };
    if (body.title === "合言葉がいる") {
      if (body.passphrase === "ひみつ") return { ok: true, ticket: "t000002" };
      return { ok: false, code: "passphrase", message: "合言葉が違います。" };
    }
    if (body.title === "断る") return { ok: false, code: "bad-key", message: "鍵が違います。" };
    moves.push(body);
    return { ok: true, ticket: "t000001" };
  },
});

async function scene(name, data, check) {
  const studio = await browser.openStudio(data);
  try {
    await check(studio);
    assert.deepEqual(studio.errors, []);
    console.log(`${name}: OK`);
  } catch (err) {
    await studio.fail();
    console.error(`${name}: 失敗`, studio.errors);
    throw err;
  } finally {
    await studio.close();
  }
}

const scenes = [
  scene("ほかの作品のコード", { projects: works(), settings }, async (s) => {
    const { page } = s;
    const choices = page.locator("#choice-buttons button");
    const has = (text) => until(async () => (await s.code()).includes(text), text);
    await s.playing();
    const before = await s.code();

    await s.paste(game("よそ", B, 2));
    await choices.first().waitFor();
    assert.deepEqual(await choices.allInnerTexts(), [
      "「作品に」を開く",
      "新しい作品として始める",
      "「作品いち」に取り込む",
      "キャンセル",
    ]);
    await choices.getByText("キャンセル").click();
    assert.equal(await s.code(), before);

    // 取り込む: 今の作品の ID と名前のまま、次の版になる
    await s.paste(game("よそ", B, 2));
    await choices.getByText("に取り込む").click();
    await has("this.n = 2");
    for (const t of [`gameId: "${A}"`, 'title: "作品いち"', "ver: 2"]) await has(t);

    // 開く: コードは入れずに、その作品へ移る
    await s.paste(game("よそ", B, 3));
    await choices.getByText("を開く").click();
    await has(`gameId: "${B}"`);
    assert.ok((await s.code()).includes("this.n = 1"));

    // 新しい作品: 知らない ID なら「開く」は出ない。ID は付け直す
    await s.playing();
    await s.paste(game("よそ", NEW, 4));
    await choices.first().waitFor();
    assert.equal(await choices.count(), 3);
    await choices.getByText("新しい作品").click();
    await has("this.n = 4");
    await until(async () => (await s.saved()).length === 3, "3本になる");
    const made = (await s.saved()).find((p) => !["p1", "p2"].includes(p.key));
    assert.ok(![A, B, NEW].includes(made.gameId));
    assert.ok((await s.code()).includes(`gameId: "${made.gameId}"`));
    const kept = (await s.saved()).filter((p) => p.key !== made.key);
    assert.ok(kept.find((p) => p.key === "p1").code.includes("this.n = 2"));
    assert.ok(kept.find((p) => p.key === "p2").code.includes("this.n = 1"));
  }),

  scene("前の版", { projects: works(), settings }, async (s) => {
    const { page } = s;
    await s.playing();
    const placed = async (n) => {
      await until(async () => (await s.code()).includes(`this.n = ${n}`), `版 ${n}`);
      await s.playing();
    };
    await s.paste(game("x", A, 2));
    await placed(2);
    const notes =
      "/* #GG-NOTES\n変更点:\n- 敵を増やした\nバグ修正:\n- 当たり判定を直した\nメッセージ:\n- 遊んでみてね\n改善案: なし\n*/\n";
    await s.paste(notes + game("x", A, 3));
    await placed(3);
    const versions = page.locator("#play-version option");
    await until(async () => (await versions.count()) === 3, "版の一覧");
    const labels = await versions.allInnerTexts();
    assert.equal(labels[0], "最新（ver 3）");
    assert.match(labels[1], /⚠ バグあり.*ver 2/);

    // 前の版を遊んでも、作品のコードは最新のまま
    const latest = await s.code();
    await page.selectOption("#play-version", { index: 1 });
    await s.playing();
    assert.match(await page.innerText("#play-banner-text"), /ver 2 を試しに.*最新は ver 3/);
    assert.match(await page.innerText("#history-notes"), /ver 3 で直したバグ: 当たり判定を直した/);
    assert.equal(await s.code(), latest);
    // 戻して作る依頼で、バグのある版と、遊んでいる版との違いを知らせる
    await page.click('[data-tab="prompt"]');
    await page.click('[data-purpose="revert"]');
    await page.selectOption("#pf-revert-ver", { index: 1 });
    assert.match(
      await page.innerText("[data-ui=field-warn]"),
      /遊んでいるのは ver 2 .*は ver 3 です/,
    );
    await page.click("#play-latest");
    assert.ok(await page.isHidden("#play-banner"));
    await s.playing();

    // メッセージは、タブに印が付き、開くと消える
    assert.ok(await page.isVisible("#message-dot"));
    await page.click('[data-view="message"]');
    assert.ok(await page.isHidden("#message-dot"));
    assert.match(
      await page.innerText("#message-log"),
      /AIからのメッセージ・ver 3[\s\S]*遊んでみてね/,
    );

    // 変えたことが一覧に出る。文法エラーのある版には印が付く
    await s.paste(
      notes.replace("変更点:", "変更点:\n- 弾を足した（意図: 楽しく）") + game("x", A, 4) + "}",
    );
    await until(async () => (await versions.count()) === 4, "壊れた版");
    assert.equal(await versions.first().innerText(), "最新（ver 4・❌ エラー）");
    assert.match((await versions.allInnerTexts())[1], /ver 3\u3000敵を増やした（/);
    await s.paste(game("x", A, 5));
    await placed(5);
    assert.match((await versions.allInnerTexts())[1], /^❌ エラー\u3000ver 4\u3000弾を足した（/);
    await page.selectOption("#play-version", { index: 1 });
    assert.match(await page.innerText("#history-notes"), /コードにエラーがあり、動きません/);
    await page.click("#play-latest");
    await s.playing();
  }),

  scene("できない答え", { projects: works(), settings }, async (s) => {
    const { page } = s;
    await s.playing();
    const before = await s.code();
    await s.paste(
      "#GG-REQUEST\n【生徒向け】\n通信はできません。\nかわりにできること:\n1. ひとり用にする\n【開発者向け】\nできないこと: オンライン対戦\n",
    );
    await page.locator("#request-box").waitFor();
    assert.match(await page.innerText("#request-student"), /通信はできません/);
    assert.match(await page.innerText("#request-how"), /AIのチャットに番号/);
    assert.match(await page.innerText("#message-log"), /できない[\s\S]*通信はできません/);
    assert.equal(await s.code(), before);
    await until(async () => (await s.saved()).some((p) => p.requests?.length === 1), "残る");
    await page.click("#request-close");
    assert.ok(await page.isHidden("#request-box"));
    await page.click('[data-tab="prompt"]');
    assert.match(await page.innerText("#ideas-summary"), /1 件/);
  }),

  scene("エラーの行", { projects: works(), settings }, async (s) => {
    const { page } = s;
    await s.playing();
    await s.paste(`// 1行目\nthrow new Error("だめ");\n${game("x", A, 2)}`);
    await page.locator("#error-box").waitFor();
    assert.equal(await page.innerText("#error-code"), "400");
    await page.click("#error-box summary");
    assert.match(await page.innerText("#error-message"), /だめ/);
    await page.click("#goto-line");
    assert.ok(await page.isVisible("#view-code"));
    const chosen = await page.evaluate(() => {
      const el = document.getElementById("code");
      return el.value.slice(el.selectionStart, el.selectionEnd);
    });
    assert.equal(chosen, 'throw new Error("だめ");');
    assert.ok(s.errors.length && s.errors.every((e) => /だめ/.test(e)));
    s.errors.length = 0; // 枠の中のエラー
    // エラーのあるあいだは提出できない
    const button = page.locator("#oneclick-submit");
    await page.click('[data-tab="submit"]');
    assert.match(await page.innerText("#checks-ng"), /最後の実行でエラーが出ています/);
    assert.ok(await button.isDisabled());
    assert.equal(await page.locator("#checks-auto").count(), 0);
    if (process.env.SHOTS)
      await page.screenshot({ path: join(process.env.SHOTS, "checks-ng.png") });
    await page.click('[data-view="game"]');
    // 直ったコードを貼ると、エラーは消える
    await s.paste(game("x", A, 3));
    await s.playing();
    await page.click('[data-tab="submit"]');
    await page.locator("#checks-auto summary").click();
    assert.match(await page.innerText("#checks-auto"), /✔\s*エラーなしで動いた/);
    assert.equal(await page.locator("#checks-ng").count(), 0);
    assert.ok(await button.isEnabled());
    assert.ok(await page.isHidden("#error-box"));
  }),

  scene("作品の削除", { projects: works(), settings }, async (s) => {
    const { page } = s;
    await s.playing();
    const cards = page.locator("#project-list > li");
    assert.match(await page.locator("#project-list [aria-current]").innerText(), /作品いち/);
    await cards.filter({ hasText: "作品いち" }).getByText("削除").click();
    // 元に戻せないので、うっかり Enter や Esc を押しても消えない
    const dialog = page.locator("#choice-dialog");
    for (const key of ["Enter", "Escape"]) {
      await dialog.waitFor();
      await page.keyboard.press(key);
      await dialog.waitFor({ state: "hidden" });
      assert.equal((await s.saved()).length, 2, key);
      await cards.filter({ hasText: "作品いち" }).getByText("削除").click();
    }
    assert.match(await choose(page, "削除する"), /作品いち/);
    await until(async () => (await cards.count()) === 1, "1本になる");
    assert.deepEqual(
      (await s.saved()).map((p) => p.key),
      ["p2"],
    );
    await until(async () => (await s.code()).includes(B), "残った作品を開く");
  }),

  scene(
    "提出の結果",
    {
      projects: [
        {
          ...works()[0],
          code: short(game("作品いち", A, 1)),
          submitKey: "a".repeat(64),
          submittedAs: { memberId: OLD_ID, gameId: A },
          // 前の版で、中身のない返事を結果として残したもの
          lastSubmit: {
            kind: "submit",
            ticket: "t000009",
            state: "",
            message: "",
            at: Date.now(),
            gameId: A,
            memberId: OLD_ID,
          },
        },
      ],
      settings,
    },
    async (s) => {
      const { page } = s;
      await s.playing();
      await page.click('[data-tab="submit"]');
      const result = page.locator("#submit-status");
      await result.getByText("前に提出した作品です").waitFor();
      // 合言葉を入れずにやめても、「提出失敗」にしない
      await page.click("#oneclick-submit");
      await page.locator("#choice-buttons button", { hasText: "提出する" }).click();
      assert.match(await choose(page, "決定"), /合言葉が必要です/);
      assert.match(await choose(page, "やめる"), /合言葉が必要です/);
      assert.match(await choose(page), /受け付けられませんでした/);
      await result.getByText("前に提出した作品です").waitFor();
      assert.equal((await s.saved())[0].lastSubmit.ticket, "t000009");
    },
  ),

  scene(
    "最新が提出済みか",
    { projects: [{ ...works()[0], code: short(game("届く", A, 1)) }], settings },
    async (s) => {
      const { page } = s;
      const status = page.locator("#submit-status");
      const button = page.locator("#oneclick-submit");
      const shot = async (name) =>
        process.env.SHOTS && page.screenshot({ path: join(process.env.SHOTS, `${name}.png`) });
      await s.playing();
      await page.click('[data-tab="submit"]');
      await status.getByText("まだ提出していません").waitFor();
      await shot("submit-never");
      await button.click();
      await page.locator("#choice-buttons button", { hasText: "提出する" }).click();
      await status.getByText("ver 1 をチェックしています").waitFor();
      assert.equal(await button.innerText(), "チェック中…");
      assert.ok(await button.isDisabled());
      await shot("submit-sending");
      await status.getByText("最新の内容（ver 1）が提出済みです").waitFor({ timeout: 15000 });
      assert.equal(await button.innerText(), "提出済み");
      assert.ok(await button.isDisabled());
      await shot("submit-latest");

      // 名前だけを変えても（ver は同じ）、変更として出る。戻せば提出済みに戻る
      const slug = page.locator("#game-slug");
      for (const [name, text, label] of [
        ["cat", "まだ提出していない変更があります", "🚀 変更を提出する"],
        ["test", "が提出済みです", "提出済み"],
      ]) {
        await slug.fill(name);
        await slug.press("Tab");
        await status.getByText(text).waitFor();
        await until(async () => (await button.innerText()) === label, label);
      }

      await s.paste(short(game("届く", A, 2)));
      await s.playing();
      await page.click('[data-tab="submit"]');
      await status.getByText("まだ提出していない変更があります").waitFor();
      assert.match(await status.innerText(), /に提出した ver 1 は、.*今の作品は ver 2 です/);
      await until(async () => (await button.innerText()) === "🚀 ver 2 を提出する", "ボタン");
      assert.ok(await button.isEnabled());
      await shot("submit-changed");
    },
  ),

  scene(
    "メンバーIDの切り替え",
    {
      projects: [
        ...works(),
        { key: "p3", updatedAt: 0, gameId: NEW, code: game("だれかの", NEW, 1, "未入力") },
      ],
      settings,
    },
    async (s) => {
      const { page } = s;
      const titles = (list) => page.locator(`${list} li strong`).allTextContents();
      const others = page.locator("#other-projects");
      const badge = () => page.innerText("#student-badge");
      await s.playing();
      assert.equal(await others.count(), 0);
      await changeId(page, "B26999");
      // 何も聞かず、何も移さない。前のIDの作品は閉じて、下に分けて出す
      await others.getByText("ほかのIDの作品 2本").waitFor();
      assert.equal(await page.locator("#choice-dialog").isVisible(), false);
      assert.deepEqual(await titles("#other-projects"), ["作品いち", "作品に"]);
      // だれのものか決まっていない作品は、今のIDのものになる
      assert.deepEqual(await titles("#project-list"), ["だれかの"]);
      const newId = memberIn(await badge());
      await until(async () => (await s.code()).includes(`author: "${newId}"`), "自分の作品を開く");
      await shot(page, "switch-list");

      // 移す: 提出していない作品は、その場で移って開く
      const card = (title) => others.locator("li", { hasText: title });
      assert.equal(await moveIn(page)("作品いち"), `「作品いち」は ${OLD_ID} の作品です。`);
      await until(async () => (await s.code()).includes(`gameId: "${A}"`), "移して開く");
      await page.click('[data-tab="projects"]');
      await others.getByText("ほかのIDの作品 1本").waitFor();
      const saved = async (key) => (await s.saved()).find((p) => p.key === key);
      assert.ok((await saved("p1")).code.includes(`author: "${newId}"`));
      assert.ok((await saved("p2")).code.includes(`author: "${OLD_ID}"`));

      // 開く: IDを切り替えるか聞く。やめたら、何も変わらない
      await card("作品に").click();
      await choose(page, "やめる");
      assert.equal(memberIn(await badge()), newId);
      await card("作品に").click();
      await page.locator("#choice-dialog").waitFor();
      await shot(page, "switch-ask");
      await choose(page, `${OLD_ID} として開く`);
      await until(async () => (await s.code()).includes(`gameId: "${B}"`), "切り替えて開く");
      // 学籍番号も、そのIDのものに戻る
      assert.ok((await badge()).includes(`${OLD_ID}（A26123）`));

      // ほかのIDの作品のコードを貼って「開く」を選んだときも聞く
      await s.playing();
      await s.paste(game("よそ", A, 5));
      await choose(page, "「作品いち」を開く");
      await choose(page, `${newId} として開く`);
      await until(async () => (await s.code()).includes(`gameId: "${A}"`), "貼ったコードの作品");
      assert.ok((await badge()).includes(`${newId}（B26999）`));

      // 開き直しても、今のIDの作品から始まる
      await page.reload();
      await s.playing();
      assert.equal(memberIn(await badge()), newId);
      assert.ok((await s.code()).includes(`author: "${newId}"`));
      assert.ok(!moves.some((m) => m.title === "作品いち"), "中継には何も頼まない");
    },
  ),

  scene("作品の移動", { projects: submitted(["移る", "断る"]), settings }, async (s) => {
    const { page } = s;
    await s.playing();
    await page.click("#student-badge");
    await page.fill("#student-dialog-input", "あ");
    await page.click("#student-dialog-ok");
    assert.match(await page.innerText("#student-dialog-error"), /使えない文字/);
    await page.click("#student-dialog-later");
    await changeId(page, "B26999");
    const to = memberIn(await page.innerText("#student-badge"));
    const move = moveIn(page);
    const saved = async (key) => (await s.saved()).find((p) => p.key === key);

    assert.match(await move("移る"), /提出した作品なので、作者を変えるのに1〜3分かかります/);
    // 結果が届くまでは、開くことも消すこともできない
    const card = page.locator("#other-projects li", { hasText: "移る" });
    await card.getByText(`作者を ${to} に変えています…`).waitFor();
    assert.equal(await card.getAttribute("aria-disabled"), "true");
    for (const button of await card.getByRole("button").all()) assert.ok(await button.isDisabled());
    await card.click({ position: { x: 5, y: 5 } });
    assert.equal(await page.locator("#choice-dialog").isVisible(), false);
    await shot(page, "moving");
    await until(async () => (await saved("p1")).submittedAs.memberId === to, "移動の結果");
    assert.ok((await saved("p1")).code.includes(`author: "${to}"`));
    // 頼むのは、選んだ作品だけ
    assert.deepEqual(
      moves.map((m) => [m.fromMemberId, m.memberId, m.gameId]),
      [[OLD_ID, to, A]],
    );
    await page.locator("#project-list li", { hasText: "移る" }).click();
    await page.click('[data-tab="submit"]');
    await page.locator("#submit-status").getByText("に変えました").waitFor();

    // 断られた作品は、前のメンバーIDのまま
    await page.click('[data-tab="projects"]');
    await move("断る");
    assert.match(await choose(page), /「断る」の作者を変えられませんでした/);
    assert.equal((await saved("p2")).submittedAs.memberId, OLD_ID);
  }),

  scene("合言葉", { projects: submitted(["残す", "合言葉がいる"]), settings }, async (s) => {
    const { page } = s;
    await s.playing();
    await changeId(page, "B26999");
    await moveIn(page)("合言葉がいる");
    const input = page.locator("#choice-input");
    await input.waitFor();
    assert.ok(await input.evaluate((el) => el === document.activeElement), "すぐに打てる");
    for (let i = 0; i < 4; i++) {
      await page.keyboard.type("ちがう");
      await page.keyboard.press("Enter");
      await until(async () => (await input.inputValue()) === "", "もう一度聞く");
    }
    // 何回間違えても、続けて入れられる
    assert.match(await page.innerText("#choice-message"), /合言葉が違います/);
    await shot(page, "passphrase");
    await input.fill("ひみつ");
    await choose(page, "決定");
    const moved = async () => (await s.saved()).find((p) => p.key === "p2").submittedAs.memberId;
    await until(async () => (await moved()) !== OLD_ID, "移動の結果");
    // 人が確かめる移動なら、わけを知らせる
    assert.match(await choose(page), /に変えました。\n先輩が確かめてから変わります/);
  }),

  // サイトにある4本のうち、3本がこのブラウザから提出したもの。2本まで選べる
  scene(
    "自信作を選ぶ",
    {
      projects: [
        ...works(),
        { key: "p3", updatedAt: 0, gameId: NEW, code: game("作品さん", NEW, 1), cover: true },
      ].map((p) => ({
        ...p,
        submitKey: p.key.slice(1).repeat(64),
        submittedAs: { memberId: OLD_ID, gameId: p.gameId },
      })),
      settings,
      site: {
        builtAt: 1,
        games: [
          [A, "作品いち", true],
          [B, "作品に", false],
          [NEW, "作品さん", false],
          ["other234", "別のPCの作品", false],
        ].map(([id, title, favorite]) => ({
          path: `games/2026/${OLD_ID}/test-${id}`,
          title,
          favorite,
        })),
      },
    },
    async (s) => {
      const { page } = s;
      const shot = async (name) =>
        process.env.SHOTS && page.screenshot({ path: join(process.env.SHOTS, `${name}.png`) });
      const open = page.locator("#pick-favorites");
      const item = (title) => page.locator("#favorite-dialog li button", { hasText: title });
      const marked = () => page.locator("#project-list li", { hasText: "★ 自信作" }).count();
      await s.playing();
      await page.click('[data-tab="projects"]');
      assert.equal(await marked(), 1);
      await open.click();
      assert.equal(await page.innerText("#favorite-count"), "1 / 2 本");
      assert.equal(await item("作品いち").getAttribute("aria-pressed"), "true");
      assert.ok(await item("別のPC").isDisabled());
      await item("作品に").click();
      assert.ok(await item("作品さん").isDisabled(), "上限まで選んだら、ほかは選べない");
      await shot("favorite-dialog");
      await item("作品いち").click();
      await page.click("#favorite-save");
      await until(async () => (await marked()) === 1 && (await open.isEnabled()), "結果が届く");
      // 変わったものだけを、その作品の鍵で送る
      assert.deepEqual(
        picks[0].works.sort((a, b) => a.gameId.localeCompare(b.gameId)),
        [
          { gameId: A, key: "1".repeat(64), on: false },
          { gameId: B, key: "2".repeat(64), on: true },
        ],
      );
      await page.locator("#project-list li", { hasText: "作品に" }).getByText("★ 自信作").waitFor();
      await shot("favorite-list");
      // サイトの公開が追いつく前に開き直しても、変えたあとのまま
      await page.reload();
      await s.playing();
      await page.click('[data-tab="projects"]');
      await page.locator("#project-list li", { hasText: "作品に" }).getByText("★ 自信作").waitFor();
      // 変えなければ送らない
      await open.click();
      await page.click("#favorite-save");
      assert.equal(picks.length, 1);
      // 断られたら、わけを出して、印は前のまま
      await open.click();
      await item("作品に").click();
      await item("作品いち").click();
      await item("作品さん").click();
      await page.click("#favorite-save");
      assert.match(await choose(page), /2 本までです/);
      assert.equal(await marked(), 1);
    },
  ),
];

const results = await Promise.allSettled(scenes);
await browser.close();
const failed = results.filter((r) => r.status === "rejected");
for (const { reason } of failed) console.error(reason);
if (failed.length) process.exit(1);
