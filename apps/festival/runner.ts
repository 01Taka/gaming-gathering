// 作品を動かす枠（iframe）の中身と、作品の読み込み。
// 作品のコードは、ビルドで作った games/<場所>.js（中身は文字だけ）と engine.js から受け取る。
// ファイルを直接開いた（file://）ときも、sandbox の中へ中身を渡せるようにするため。

/** 枠の中へ渡すもの */
export type RunMessage = FestivalBundle & {
  source: "gg-festival";
  engine: string;
  font?: string;
  /** 何人目の番か（1から） */
  player: number;
};

const bundles: Record<string, FestivalBundle> = {};
window.GG_GAME = (ref, bundle) => {
  bundles[ref] = bundle;
};

/** 作品を読み込む。読み込めなければ null */
export function loadBundle(ref: string, done: (bundle: FestivalBundle | null) => void) {
  const script = document.createElement("script");
  const finish = () => {
    script.remove();
    const bundle = bundles[ref] ?? null;
    delete bundles[ref];
    done(bundle);
  };
  script.onload = finish;
  script.onerror = finish;
  script.src = `games/${ref}.js`;
  document.body.append(script);
}

/**
 * 枠の中のページで動く関数。親からエンジンと作品を受け取って動かす。
 * 文字にして枠へ渡すので、この関数の外にあるもの（import や定数）は使えない
 */
function runner() {
  window.addEventListener("message", function start(e: MessageEvent<RunMessage | undefined>) {
    const msg = e.data;
    if (e.source !== parent || msg?.source !== "gg-festival") return;
    window.removeEventListener("message", start);
    const run = (code: string, name: string) => {
      const script = document.createElement("script");
      script.textContent = `${code}\n//# sourceURL=${name}`;
      document.body.append(script);
    };
    run(msg.engine, "gg-engine.js");
    const { GG } = window as unknown as {
      GG: {
        config: (options: object) => void;
        addAssets: (assets: Record<string, string>) => void;
        boot: () => void;
      };
    };
    GG.config({ mode: "festival", player: msg.player, cover: msg.cover, font: msg.font });
    GG.addAssets(msg.assets);
    run(msg.code, "game.js");
    GG.boot();
  });
}

export const RUNNER_HTML = `<!doctype html>
<html lang="ja">
<meta charset="utf-8">
<title>GG runner</title>
<style>
html, body { margin: 0; height: 100%; background: #000; overflow: hidden; color: #fff;
  font-family: system-ui, "Segoe UI", "Yu Gothic UI", Meiryo, sans-serif; }
#gg-root { width: 100vw; height: 100vh; }
</style>
<body><div id="gg-root"></div><script>(${runner})()</script></body>
</html>`;
