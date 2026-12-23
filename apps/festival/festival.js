// 文化祭プレイヤー: 選んだセットの作品を順番に流し、作品の切れ目でプレイヤーを交代する
(function () {
  "use strict";

  var config = window.__festivalConfig || { title: "Gaming Gathering", sets: [] };
  // 作品の名前・作者・操作・サムネイルの有無（ビルドが作る works.js）。ない作品は、名前なしの紺色で出す
  var works = window.__ggWorks || {};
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
  var REVEAL_MS = 600; // 最終結果で、1本ずつ星を出す間
  var FINAL_GUARD_MS = 1500; // 結果が出そろった直後の連打で、待機画面に戻らないように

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
    finalDoneAt: 0, // 最終結果が出そろった時刻（0 なら、まだ途中）
  };

  var $ = function (id) {
    return document.getElementById(id);
  };
  function make(tag, className, text) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    if (text) el.textContent = text;
    return el;
  }

  function fillCover(box, ref) {
    box.textContent = "";
    if (!works[ref] || !works[ref].cover) return box;
    var img = make("img");
    img.src = "games/" + ref + ".jpg";
    img.alt = "";
    box.appendChild(img);
    return box;
  }

  /** stars 個ぶん光った星を、total 個ならべる */
  function fillStars(box, stars, total) {
    box.textContent = "";
    for (var i = 0; i < total; i++) box.appendChild(make("span", i < stars ? "" : "empty", "★"));
  }

  // 音は、最初にキーが押されてから用意する（ブラウザは、操作の前に音を出させない）
  var audio = null;
  function sound(name) {
    if (!window.__ggSound || !window.AudioContext) return;
    audio = audio || new AudioContext();
    window.__ggSound(audio, audio.destination, name, 0.6);
  }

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
  /** 背景に、サムネイルをゆっくり流す */
  function renderWall() {
    var refs = Object.keys(works).filter(function (ref) {
      return works[ref].cover;
    });
    if (!refs.length) return;
    for (var r = 0; r < 3; r++) {
      var row = make("div", "wall-row");
      // 横長の画面でも途切れないよう、少ないときはくり返す。後ろの半分は、前の半分と同じ並び
      var half = refs.length * Math.ceil(6 / refs.length);
      for (var i = 0; i < half * 2; i++) {
        row.appendChild(fillCover(make("div", "cover"), refs[((i % half) + r * 2) % refs.length]));
      }
      $("wall").appendChild(row);
    }
  }

  /** 遊ぶのにかかるおよその時間（分）。1本につき、交代や結果の画面で30秒ほど足す */
  function minutesOf(games) {
    var sec = games.reduce(function (sum, ref) {
      return sum + ((works[ref] && works[ref].timeLimit) || 90) + 30;
    }, 0);
    return Math.max(1, Math.round(sec / 60));
  }

  function renderLobby() {
    $("festival-title").textContent = config.title || "Gaming Gathering";
    var setList = $("set-list");
    setList.textContent = "";
    config.sets.forEach(function (set, i) {
      var div = make("div", "set" + (i === state.setIndex ? " selected" : ""));
      var covers = make("div", "set-covers");
      set.games.forEach(function (ref) {
        covers.appendChild(fillCover(make("div", "cover"), ref));
      });
      div.appendChild(covers);
      div.appendChild(make("span", "", set.name));
      div.appendChild(
        make("span", "small", set.games.length + "本・約" + minutesOf(set.games) + "分"),
      );
      setList.appendChild(div);
    });
    var playerList = $("player-list");
    playerList.textContent = "";
    for (var p = 1; p <= MAX_PLAYERS; p++) {
      playerList.appendChild(
        make("div", "player" + (p === state.players ? " selected" : ""), p + "人"),
      );
    }
    $("lobby-help").textContent =
      (config.sets.length > 1 ? "↑ ↓ でセット、" : "") + "← → で人数をえらべます";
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

  /** 使うもの（works.js の keys）を、キーの絵にする */
  var KEY_LABELS = {
    move: ["←", "→", "↑", "↓"],
    space: ["スペース"],
    shift: ["シフト"],
    mouse: ["マウス"],
  };

  function showSwap() {
    clearTimers();
    state.lastInput = Date.now();
    var ref = state.games[state.index];
    var info = works[ref] || { title: "", author: "", keys: [] };
    var many = state.players > 1;
    $("swap").dataset.player = many ? currentPlayer() : "";
    $("swap-progress").textContent = state.index + 1 + " / " + state.games.length + " 本目";
    $("swap-number").textContent = many ? currentPlayer() : "";
    $("swap-turn").textContent = many ? "プレイヤー" + currentPlayer() + "の番！" : "次のゲーム！";
    $("swap-hint").textContent = many && state.index > 0 ? "キーボードを交代してね" : "";
    fillCover($("swap-cover"), ref);
    $("swap-title").textContent = info.title;
    $("swap-author").textContent = info.author ? "作: " + info.author : "";
    $("swap-keys").textContent = "";
    info.keys.forEach(function (kind) {
      KEY_LABELS[kind].forEach(function (label) {
        $("swap-keys").appendChild(make("kbd", "", label));
      });
    });
    $("swap-keys-row").hidden = !info.keys.length;
    fillStars($("swap-stars"), totalStars(), state.games.length * 3);
    show("swap");
    sound("powerup");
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
      title: (works[ref] && works[ref].title) || ref,
      author: (works[ref] && works[ref].author) || "",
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
    var table = $("final-table");
    table.textContent = "";
    state.results.forEach(function (r, i) {
      var tr = make("tr", "waiting");
      var badge = make("span", "badge", String((i % state.players) + 1));
      if (state.players > 1) badge.dataset.player = badge.textContent;
      else badge.textContent = i + 1;
      var stars = make("td", r.skipped ? "" : "stars", r.skipped ? "スキップ" : "");
      if (!r.skipped) fillStars(stars, r.stars, 3);
      tr.appendChild(make("td")).appendChild(badge);
      tr.appendChild(make("td", "", r.title + (r.author ? "（作: " + r.author + "）" : "")));
      tr.appendChild(stars);
      table.appendChild(tr);
    });
    state.finalDoneAt = 0;
    state.lastInput = Date.now();
    $("final").classList.remove("done");
    showTotal();
    show("final");
    state.advanceTimer = setTimeout(revealFinal, REVEAL_MS);
  }

  /** 最終結果を1本ずつ出し、チームの星に足していく。all なら、残りを全部すぐに出す */
  function revealFinal(all) {
    clearTimers();
    var waiting = document.querySelectorAll("#final-table tr.waiting");
    var count = all === true ? waiting.length : 1;
    for (var i = 0; i < count; i++) waiting[i].classList.remove("waiting");
    showTotal();
    if (count < waiting.length) {
      sound("coin");
      state.advanceTimer = setTimeout(revealFinal, REVEAL_MS);
      return;
    }
    state.finalDoneAt = Date.now();
    $("final").classList.add("done");
    sound("clear");
  }

  /** 出し終わった作品の星の合計 */
  function showTotal() {
    var shown = state.results.length - document.querySelectorAll("#final-table tr.waiting").length;
    var stars = state.results.slice(0, shown).reduce(function (sum, r) {
      return sum + r.stars;
    }, 0);
    $("final-stars").textContent = stars + " / " + state.results.length * 3;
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
    var isA = e.code === "Space";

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
      } else {
        return;
      }
      sound("click");
      renderLobby();
    } else if (state.screen === "swap" && isA) {
      e.preventDefault();
      sound("start");
      startGame();
    } else if (state.screen === "final" && isA) {
      if (!state.finalDoneAt) revealFinal(true);
      else if (Date.now() - state.finalDoneAt > FINAL_GUARD_MS) toLobby();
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
  renderWall();
  renderLobby();
})();
