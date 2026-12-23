// 文化祭プレイヤー: 選んだセットの作品を順番に流し、作品の切れ目でプレイヤーを交代する
(function () {
  "use strict";

  var config = window.__festivalConfig || { title: "Gaming Gathering", sets: [] };
  var MAX_PLAYERS = 4;
  var LOAD_TIMEOUT_SEC = 15; // 読み込みが終わる（ready が届く）まで
  // 作品からの合図（1秒ごと）がこれだけ途切れたら、固まったとみなす
  var SILENCE_LIMIT_SEC = 4;
  // 最初の合図（alive）が届くまでは長めに待つ。素材の準備などで、始まる瞬間がいちばん重い
  // （CPU を12分の1にした測定で、ここだけ最大3.3秒。始まったあとはこれより短かった）
  var START_SILENCE_LIMIT_SEC = 8;
  // 固まった枠を消しても、ブラウザは裏の処理（プロセス）を数秒残し、すぐに作った次の枠もその中で動かそうとする。
  // すると次の作品まで固まるので、消えるまで待つ（4秒で足りた。余裕をみて5秒）
  var AFTER_HANG_MS = 5000;
  var FRAME_LOAD_MS = 4000; // 空の枠が開くまで。これより遅ければ、固まった処理の中に入ったとみて作り直す
  var EXTRA_SEC = 30; // 制限時間のほかに待つ時間（タイトル・カウントダウン・結果画面と、遅いPCの分）
  var RESULT_WAIT_MS = 2800;
  var IDLE_TO_LOBBY_SEC = 90;

  var state = {
    screen: "lobby",
    setIndex: 0,
    players: 1,
    games: [],
    index: 0,
    results: [],
    freshAt: 0, // この時刻までは次の枠を作らない（AFTER_HANG_MS）
    play: null, // 遊んでいる作品の見張り（startGame で作り直す）
    advanceTimer: null,
    lastInput: Date.now(),
    finalShownAt: 0,
  };

  var $ = function (id) {
    return document.getElementById(id);
  };
  // 作品ごとに iframe を作り直す。終わったら消して、キーボードの入力を親画面に戻す
  var frame = null;

  function removeFrame() {
    if (frame) {
      frame.remove();
      frame = null;
    }
    document.body.focus();
  }

  function show(name) {
    state.screen = name;
    ["lobby", "swap", "final"].forEach(function (id) {
      $(id).classList.toggle("active", id === name);
    });
    if (name !== "play") removeFrame();
  }

  // ---------- 待機画面 ----------
  function renderLobby() {
    $("festival-title").textContent = config.title || "Gaming Gathering";
    var setList = $("set-list");
    setList.textContent = "";
    config.sets.forEach(function (set, i) {
      var div = document.createElement("div");
      div.className = "choice" + (i === state.setIndex ? " selected" : "");
      div.textContent = set.name + "（" + set.games.length + "本）";
      setList.appendChild(div);
    });
    var playerList = $("player-list");
    playerList.textContent = "";
    for (var p = 1; p <= MAX_PLAYERS; p++) {
      var div = document.createElement("div");
      div.className = "choice" + (p === state.players ? " selected" : "");
      div.textContent = p + "人";
      playerList.appendChild(div);
    }
  }

  function toLobby() {
    clearTimers();
    show("lobby");
    renderLobby();
  }

  function startSet() {
    var set = config.sets[state.setIndex];
    if (!set || set.games.length === 0) return;
    state.games = set.games.slice();
    state.index = 0;
    state.results = [];
    showSwap();
  }

  // ---------- 交代画面 ----------
  function currentPlayer() {
    return (state.index % state.players) + 1;
  }

  function totalStars() {
    return state.results.reduce(function (sum, r) {
      return sum + r.stars;
    }, 0);
  }

  function showSwap() {
    clearTimers();
    state.lastInput = Date.now();
    $("swap-progress").textContent = "ゲーム " + (state.index + 1) + " / " + state.games.length;
    $("swap-player").textContent =
      state.players > 1 ? "次は プレイヤー " + currentPlayer() + " の番！" : "次のゲーム！";
    $("swap-hint").textContent =
      state.players > 1 && state.index > 0 ? "キーボードを交代してね" : "";
    $("swap-stars").textContent =
      state.results.length > 0 ? "ここまでのチームの星: " + totalStars() : "";
    show("swap");
  }

  // ---------- 作品の読み込み ----------
  // 作品のコードは、ビルドで作った games/<場所>.js（中身は文字だけ）と engine.js から受け取る。
  // ファイルを直接開いた（file://）ときも、sandbox の中へ中身を渡せるようにするため。
  var engineCode = window.__ggEngine || "";
  var bundles = {};
  window.GG_GAME = function (ref, bundle) {
    bundles[ref] = bundle;
  };

  function loadBundle(ref, done) {
    var script = document.createElement("script");
    function finish() {
      script.remove();
      var bundle = bundles[ref] || null;
      delete bundles[ref];
      done(bundle);
    }
    script.onload = finish;
    script.onerror = finish;
    script.src = "games/" + ref + ".js";
    document.body.appendChild(script);
  }

  // 枠の中のページで動く関数（文字にして渡す）。親からエンジンと作品を受け取って動かす
  function runner() {
    window.addEventListener("message", function start(e) {
      var msg = e.data;
      if (e.source !== parent || !msg || msg.source !== "gg-festival") return;
      window.removeEventListener("message", start);
      function run(code, name) {
        var script = document.createElement("script");
        script.textContent = code + "\n//# sourceURL=" + name;
        document.body.appendChild(script);
      }
      run(msg.engine, "gg-engine.js");
      var GG = window.GG;
      GG.config({ mode: "festival", player: msg.player, cover: msg.cover });
      GG.addAssets(msg.assets);
      run(msg.code, "game.js");
      GG.boot();
    });
  }
  var RUNNER_HTML =
    '<!doctype html><html lang="ja"><meta charset="utf-8"><title>GG runner</title><style>' +
    "html,body{margin:0;height:100%;background:#000;overflow:hidden;color:#fff;" +
    'font-family:system-ui,"Segoe UI","Yu Gothic UI",Meiryo,sans-serif}' +
    "#gg-root{width:100vw;height:100vh}</style>" +
    '<body><div id="gg-root"></div><script>(' +
    runner +
    ")()</" +
    "script></body></html>";

  // ---------- プレイ ----------
  function startGame() {
    clearTimers();
    var wait = state.freshAt - Date.now();
    if (wait > 0) {
      $("swap-hint").textContent = "準備しています…";
      state.advanceTimer = setTimeout(startGame, wait);
      return;
    }
    show("play");
    removeFrame();
    var ref = state.games[state.index];
    var play = {
      title: ref,
      author: "",
      ready: false,
      started: false, // 最初の合図（alive）が届いた
      recorded: false, // 結果は1本につき1回だけ数える
      limitSec: LOAD_TIMEOUT_SEC,
      elapsed: 0,
      silence: 0,
      lastTick: Date.now(),
    };
    state.play = play;
    loadBundle(ref, function (bundle) {
      if (state.play !== play || state.screen !== "play" || play.recorded) return; // 待機画面に戻った・スキップした
      if (!bundle || !engineCode) {
        console.warn("作品を読み込めませんでした:", ref);
        finishGame(skippedResult(), 0);
        return;
      }
      openFrame(play, bundle);
    });
  }

  function openFrame(play, bundle) {
    var player = currentPlayer();
    var el = document.createElement("iframe");
    frame = el;
    el.id = "frame";
    el.title = "game";
    // 作品のコードが制作ページの保存データ（下書き・学籍番号）に触れないよう、sandbox の中で動かす。
    // 別オリジン扱いになるので、作品が無限ループで固まっても、この画面（自動スキップの見張り）は止まらない。
    el.setAttribute("sandbox", "allow-scripts allow-pointer-lock");
    el.setAttribute("allow", "autoplay *; gamepad *");
    var retry = setTimeout(function () {
      if (frame !== el) return;
      console.warn("枠が開かないので作り直します:", play.title);
      removeFrame();
      setTimeout(function () {
        if (state.play !== play || state.screen !== "play" || play.recorded) return;
        openFrame(play, bundle);
      }, AFTER_HANG_MS);
    }, FRAME_LOAD_MS);
    el.onload = function () {
      clearTimeout(retry);
      if (frame !== el) return;
      el.focus();
      el.contentWindow.postMessage(
        {
          source: "gg-festival",
          engine: engineCode,
          assets: bundle.assets,
          cover: bundle.cover,
          code: bundle.code,
          player: player,
        },
        "*",
      );
    };
    el.srcdoc = RUNNER_HTML;
    document.body.appendChild(el);
  }

  // 見張り: 読み込めない・固まった・終わらない作品を飛ばす。
  // 画面が隠れているあいだと、PCのスリープなどでこの画面も止まっていたあいだは数えない（ブラウザが作品も止めるため）
  setInterval(function () {
    var play = state.play;
    if (state.screen !== "play" || !play || play.recorded) return;
    var now = Date.now();
    var sec = (now - play.lastTick) / 1000;
    play.lastTick = now;
    if (document.hidden || sec > 3) {
      play.silence = 0;
      return;
    }
    play.elapsed += sec;
    play.silence += sec;
    var silenceLimit = play.started ? SILENCE_LIMIT_SEC : START_SILENCE_LIMIT_SEC;
    if (play.elapsed > play.limitSec || (play.ready && play.silence > silenceLimit)) {
      console.warn("作品が止まったのでスキップします:", play.title);
      state.freshAt = now + AFTER_HANG_MS;
      finishGame(skippedResult(), 0);
    }
  }, 500);

  function skippedResult() {
    return { title: state.play.title, author: state.play.author, stars: 0, skipped: true };
  }

  /** 作品の結果を1回だけ記録し、waitMs のあとに次へ進む */
  function finishGame(result, waitMs) {
    if (state.screen !== "play" || state.play.recorded) return;
    state.play.recorded = true;
    state.results.push(result);
    clearTimers();
    state.advanceTimer = setTimeout(next, waitMs);
  }

  function next() {
    clearTimers();
    state.index += 1;
    if (state.index >= state.games.length) {
      showFinal();
    } else {
      showSwap();
    }
  }

  // ---------- 最終結果 ----------
  function showFinal() {
    clearTimers();
    var max = state.results.length * 3;
    $("final-stars").textContent = totalStars() + " / " + max;
    var table = $("final-table");
    table.textContent = "";
    state.results.forEach(function (r, i) {
      var tr = document.createElement("tr");
      var cells = [
        state.players > 1 ? "P" + ((i % state.players) + 1) : String(i + 1),
        r.title + (r.author ? "（作: " + r.author + "）" : ""),
        r.skipped ? "スキップ" : "",
      ];
      cells.forEach(function (text, c) {
        var td = document.createElement("td");
        if (c === 2 && !r.skipped) {
          td.className = "stars";
          for (var k = 0; k < 3; k++) {
            var star = document.createElement("span");
            star.textContent = "★";
            if (k >= r.stars) star.className = "empty";
            td.appendChild(star);
          }
        } else {
          td.textContent = text;
        }
        tr.appendChild(td);
      });
      table.appendChild(tr);
    });
    state.finalShownAt = Date.now();
    state.lastInput = Date.now();
    show("final");
  }

  function clearTimers() {
    clearTimeout(state.advanceTimer);
    state.advanceTimer = null;
  }

  // ---------- 作品（iframe）からの連絡 ----------
  window.addEventListener("message", function (e) {
    var msg = e.data;
    if (!msg || msg.source !== "gg") return;
    if (!frame || e.source !== frame.contentWindow) return;
    var play = state.play;
    play.silence = 0; // どの連絡も「動いている」合図になる（alive は1秒ごとに届く）
    if (msg.type === "alive") {
      play.started = true;
    } else if (msg.type === "ready") {
      if (play.ready) return;
      play.ready = true;
      play.title = String(msg.title);
      play.author = String(msg.author);
      play.elapsed = 0;
      play.limitSec = Math.max(5, Math.min(90, Number(msg.timeLimit) || 90)) + EXTRA_SEC;
    } else if (msg.type === "result") {
      finishGame(
        {
          title: play.title,
          author: play.author,
          stars: Math.max(0, Math.min(3, Number(msg.stars) || 0)),
        },
        RESULT_WAIT_MS,
      );
    } else if (msg.type === "error") {
      console.warn("作品でエラー:", play.title, msg.message);
      finishGame(skippedResult(), RESULT_WAIT_MS);
    } else if (msg.type === "admin") {
      admin(msg.action);
    }
  });

  function admin(action) {
    if (action === "lobby") {
      toLobby();
    } else if (action === "skip" && state.screen === "play") {
      // もう結果が出ているときは、数え直さずに次へ進むだけ
      if (state.play.recorded) next();
      else finishGame(skippedResult(), 0);
    }
  }

  // ---------- キーボード ----------
  window.addEventListener("keydown", function (e) {
    state.lastInput = Date.now();
    if (e.ctrlKey && e.shiftKey && e.code === "KeyS") return admin("skip");
    if (e.ctrlKey && e.shiftKey && e.code === "KeyL") return admin("lobby");
    var isA = e.code === "Space" || e.code === "KeyZ" || e.code === "Enter";

    if (state.screen === "lobby") {
      if (e.code === "ArrowUp" || e.code === "KeyW") {
        state.setIndex = (state.setIndex + config.sets.length - 1) % config.sets.length;
      } else if (e.code === "ArrowDown" || e.code === "KeyS") {
        state.setIndex = (state.setIndex + 1) % config.sets.length;
      } else if (e.code === "ArrowLeft" || e.code === "KeyA") {
        state.players = Math.max(1, state.players - 1);
      } else if (e.code === "ArrowRight" || e.code === "KeyD") {
        state.players = Math.min(MAX_PLAYERS, state.players + 1);
      } else if (isA) {
        e.preventDefault();
        startSet();
        return;
      }
      renderLobby();
    } else if (state.screen === "swap" && isA) {
      e.preventDefault();
      startGame();
    } else if (state.screen === "final" && isA && Date.now() - state.finalShownAt > 2000) {
      toLobby();
    }
  });

  // 放置されたら待機画面に戻す
  setInterval(function () {
    if (state.screen === "swap" || state.screen === "final") {
      if (Date.now() - state.lastInput > IDLE_TO_LOBBY_SEC * 1000) toLobby();
    }
  }, 5000);

  if (config.sets.length === 0) {
    $("festival-title").textContent = "playlist.js にセットがありません";
  }
  renderLobby();
})();
