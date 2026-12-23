// 文化祭プレイヤーを本物のブラウザで動かして確かめる（npm run test:browser。先に npm run build）
//   ・無限ループ・エラー・読み込めない作品を飛ばして、次の作品に進む（ファイルから直接開いたときも）
//   ・結果が出たあとに管理者キーでスキップしても、1本は1回だけ数える
// Playwright は作品の枠（iframe）にも入りこむので、固まった作品があると、次の作品まで止まって見える。
// ふだんの Chrome と同じ動きで確かめるため、Chrome を自分で起動し、外側のページだけに DevTools でつなぐ。
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { spawn } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { findChrome } from "../scripts/find-chrome.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist", "festival");
if (!existsSync(join(dist, "engine.js"))) {
  console.error("dist/festival がありません。先に npm run build を実行してください。");
  process.exit(1);
}
const chrome = findChrome();
if (!chrome) {
  console.error("Chrome が見つかりません（CHROME_PATH で場所を指定できます）");
  process.exit(1);
}

const define = (title, body) =>
  `GG.defineGame({ api: 1, meta: { title: "${title}", author: "test-member" }, timeLimit: 5, ${body} });`;
const GAMES = {
  quick: define("quick", "update(g) { if (g.time > 0.3) g.end({ cleared: true, stars: 3 }); }"),
  // 描画の遅い環境（CI）でも同じ時刻に固まるよう、ゲームの中の時間ではなく実際の時間で固める。
  // ゲームの時間だと、固まるまでに30秒ほどかかり、先に全体の上限（35秒）で飛ばされることがある
  hang: `${define("hang", "update() {}")} setTimeout(() => { while (true) {} }, 3000);`,
  "load-hang": "while (true) {}",
  error: define("error", "update(g) { if (g.time > 0.3) nothing.x = 1; }"),
  syntax: "GG.defineGame({ api: 1, ",
};
const SETS = {
  hang: ["test/hang", "test/quick"],
  broken: ["test/error", "test/syntax", "test/missing", "test/quick"],
  "load-hang": ["test/load-hang", "test/quick"],
  skip: ["test/quick", "test/quick"],
  sound: ["test/sound"],
};

const work = mkdtempSync(join(tmpdir(), "gg-festival-"));
const site = join(work, "site");
cpSync(dist, site, { recursive: true });
mkdirSync(join(site, "games", "test"), { recursive: true });
const bundle = (name, data) =>
  writeFileSync(
    join(site, "games", "test", `${name}.js`),
    `GG_GAME(${JSON.stringify(`test/${name}`)}, ${JSON.stringify(data)});`,
  );
for (const [name, code] of Object.entries(GAMES)) bundle(name, { assets: {}, code });
// ライブラリの効果音が sandbox の中に届くか（音の用意ができないと console.warn が出る）
const se = JSON.parse(readFileSync(join(root, "library", "catalog.json"), "utf8")).assets[0];
bundle("sound", {
  assets: {
    [se.id]: `data:audio/ogg;base64,${readFileSync(join(root, "library", se.file)).toString("base64")}`,
  },
  code: define(
    "sound",
    `setup(g) { g.sound.play("${se.id}"); }, update(g) { if (g.time > 0.3) g.end({ stars: 2 }); }`,
  ),
});
writeFileSync(
  join(site, "playlist.js"),
  `GG_FESTIVAL(${JSON.stringify({
    title: "test",
    sets: Object.entries(SETS).map(([name, games]) => ({ name, games })),
  })});`,
);

const MIME = { ".html": "text/html", ".js": "text/javascript" };
const server = createServer((req, res) => {
  try {
    const file = join(site, new URL(req.url, "http://x").pathname);
    const body = readFileSync(file);
    res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const URLS = {
  http: `http://127.0.0.1:${server.address().port}/index.html`,
  file: pathToFileURL(join(site, "index.html")).href,
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const children = [];
/** 今のテストが開いたページ（失敗したときに記録を出すため） */
const opened = new AsyncLocalStorage();

/** Chrome を起動して、外側のページに DevTools（WebSocket）でつなぐ */
async function openPage() {
  const profile = join(work, `profile-${children.length}`);
  const child = spawn(
    chrome,
    [
      "--headless=new",
      "--no-sandbox",
      "--no-first-run",
      "--mute-audio",
      "--enable-unsafe-swiftshader",
      "--window-size=1280,720",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  children.push(child);
  const portFile = join(profile, "DevToolsActivePort");
  const port = await until("Chrome の起動", 20000, () => {
    return existsSync(portFile) && readFileSync(portFile, "utf8").split("\n")[0];
  });
  const target = await until("Chrome のページ", 10000, async () => {
    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    return list.find((t) => t.type === "page");
  });
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  let lastId = 0;
  const waiting = new Map();
  ws.addEventListener("message", (e) => {
    const msg = JSON.parse(e.data);
    if (!msg.id) return;
    const { resolve, reject } = waiting.get(msg.id);
    waiting.delete(msg.id);
    if (msg.error) reject(new Error(msg.error.message));
    else resolve(msg.result);
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      waiting.set(++lastId, { resolve, reject });
      ws.send(JSON.stringify({ id: lastId, method, params }));
    });
  return {
    send,
    async evaluate(fn, ...args) {
      const r = await send("Runtime.evaluate", {
        expression: `(${fn})(...${JSON.stringify(args)})`,
        returnByValue: true,
        awaitPromise: true,
      });
      if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
      return r.result.value;
    },
    async press(key, code, keyCode, modifiers = 0) {
      const params = { key, code, windowsVirtualKeyCode: keyCode, modifiers };
      await send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...params });
      await send("Input.dispatchKeyEvent", { type: "keyUp", ...params });
    },
  };
}

/** fn が値を返すまで待つ */
async function until(what, timeout, fn) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v;
    await sleep(100);
  }
  throw new Error(`待ちきれませんでした: ${what}（${timeout / 1000}秒）`);
}

/** 外側のページで動かす: 画面の移り変わり・作品からの連絡・注意（console.warn）を __log に残す */
function recorder(isHidden) {
  if (window !== top) return;
  if (isHidden) {
    window.__hidden = true;
    Object.defineProperty(document, "hidden", { get: () => window.__hidden });
  }
  window.__log = [];
  window.__maxGap = 0;
  let last = performance.now();
  const add = (what) => window.__log.push([Math.round(performance.now()), what]);
  setInterval(() => {
    const now = performance.now();
    window.__maxGap = Math.max(window.__maxGap, now - last);
    last = now;
  }, 50);
  let shown = "";
  const watch = () => {
    const screen = document.querySelector(".screen.active")?.id ?? "play";
    if (screen !== shown) add((shown = screen));
  };
  addEventListener("DOMContentLoaded", () => {
    const options = { subtree: true, attributes: true, attributeFilter: ["class"] };
    new MutationObserver(watch).observe(document.body, options);
    watch();
  });
  addEventListener("message", (e) => {
    if (e.data?.source !== "gg") return;
    window.__lastSign = performance.now(); // 作品が最後に動いていた時刻
    if (e.data.type !== "alive") add(e.data.type);
  });
  const warn = console.warn;
  console.warn = (...args) => {
    add(`warn: ${args.join(" ")}`);
    warn(...args);
  };
}

/** 待機画面からセットを選んで、最初の作品を始める */
async function start(kind, setName, { hidden = false } = {}) {
  const page = await openPage();
  opened.getStore().push(page);
  await page.send("Page.enable");
  await page.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `(${recorder})(${hidden})`,
  });
  await page.send("Page.navigate", { url: URLS[kind] });
  await until("待機画面", 10000, () => page.evaluate(() => window.__log?.length > 0));
  for (let i = 0; i < Object.keys(SETS).indexOf(setName); i++) {
    await page.press("ArrowDown", "ArrowDown", 40);
  }
  await space(page);
  await has(page, "swap");
  await space(page);
  return page;
}

const space = (page) => page.press(" ", "Space", 32);
/** what（画面の名前か、作品からの連絡）が count 回あるまで待つ */
const has = (page, what, count = 1, timeout = 45000) =>
  until(`${what} ${count}回`, timeout, () =>
    page.evaluate((w, n) => window.__log.filter((l) => l[1] === w).length >= n, what, count),
  );
/** 作品が固まる（1秒ごとの合図が途切れる）まで待つ */
const hung = (page) =>
  until("作品が固まる", 45000, () =>
    page.evaluate(() => performance.now() - window.__lastSign > 2500),
  );
const log = (page) => page.evaluate(() => window.__log);
async function final(page) {
  await has(page, "final");
  return page.evaluate(() => ({
    stars: document.getElementById("final-stars").textContent,
    rows: [...document.querySelectorAll("#final-table tr")].map((tr) => tr.children[2].className),
  }));
}
const timeOf = (list, what) => list.find((l) => l[1] === what)?.[0];

const tests = {
  // 固まった作品（無限ループ）は、合図が途切れて4秒ほどで飛ばす
  ...Object.fromEntries(
    ["file", "http"].map((kind) => [
      `無限ループの作品を飛ばす（${kind}）`,
      async () => {
        const page = await start(kind, "hang");
        await has(page, "swap", 2);
        const list = await log(page);
        const skipped = list.filter((l) => l[1] === "swap")[1][0];
        const silence = skipped - (await page.evaluate(() => window.__lastSign));
        assert.ok(silence > 3500 && silence < 7000, `合図が途切れてから飛ばすまで ${silence}ms`);
        assert.ok((await page.evaluate(() => window.__maxGap)) < 3000, "プレイヤーが固まった");
        await space(page);
        assert.deepEqual(await final(page), { stars: "3 / 6", rows: ["", "stars"] });
      },
    ]),
  ),
  "読み込みで固まる作品を飛ばす（file）": async () => {
    const page = await start("file", "load-hang");
    await has(page, "swap", 2);
    const list = await log(page);
    const waited = list.filter((l) => l[1] === "swap")[1][0] - timeOf(list, "play");
    assert.ok(waited > 13000 && waited < 22000, `飛ばすまで ${waited}ms`);
  },
  "エラー・文法エラー・ない作品を飛ばす（file）": async () => {
    const page = await start("file", "broken");
    for (const n of [2, 3, 4]) {
      await has(page, "swap", n);
      await space(page);
    }
    assert.deepEqual(await final(page), { stars: "3 / 12", rows: ["", "", "", "stars"] });
  },
  "固まった直後に管理者がスキップしても、次の作品が動く（file）": async () => {
    const page = await start("file", "hang");
    await has(page, "ready");
    await hung(page);
    // 固まった枠にはキーが届かないので、外側のページに直接送る
    await page.evaluate(() => {
      const keys = { code: "KeyS", ctrlKey: true, shiftKey: true };
      window.dispatchEvent(new KeyboardEvent("keydown", keys));
    });
    await has(page, "swap", 2, 2000);
    await space(page);
    assert.deepEqual(await final(page), { stars: "3 / 6", rows: ["", "stars"] });
  },
  "結果のあとのスキップは数え直さない（http）": async () => {
    const page = await start("http", "skip");
    await has(page, "result");
    await page.press("S", "KeyS", 83, 2 + 8);
    await has(page, "swap", 2, 2000); // 結果画面の残りを待たずに進む
    await space(page);
    assert.deepEqual(await final(page), { stars: "6 / 6", rows: ["stars", "stars"] });
  },
  "画面が隠れているあいだは飛ばさない（http）": async () => {
    const page = await start("http", "hang", { hidden: true });
    await has(page, "ready");
    await hung(page);
    await sleep(13000);
    assert.equal((await log(page)).at(-1)[1], "ready");
    await page.evaluate(() => (window.__hidden = false));
    await has(page, "swap", 2, 15000);
  },
  "効果音つきの作品が動く（file）": async () => {
    const page = await start("file", "sound");
    assert.deepEqual(await final(page), { stars: "2 / 3", rows: ["stars"] });
  },
};

// 1つずつ別の Chrome で動かす。描画が重く、4つ同時だと遅い CI でゲームの時間が伸びて待ちきれないので、2つまで
const queue = Object.entries(tests);
let failed = 0;
async function worker() {
  for (let t = queue.shift(); t; t = queue.shift()) {
    const [name, fn] = t;
    const pages = [];
    try {
      await opened.run(pages, fn);
      console.log(`ok   ${name}`);
    } catch (err) {
      failed++;
      const logs = await Promise.all(pages.map((p) => log(p).catch((e) => e.message)));
      console.error(`FAIL ${name}\n${err.stack}\n記録: ${JSON.stringify(logs)}`);
    }
  }
}
await Promise.all([worker(), worker()]);
for (const c of children) c.kill("SIGKILL");
server.close();
await sleep(500);
rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
console.log(failed ? `festival: ${failed} 件失敗` : "festival: ok");
process.exit(failed ? 1 : 0);
