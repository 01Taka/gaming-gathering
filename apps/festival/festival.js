// 文化祭プレイヤー: 選んだセットの作品を順番に流し、作品の切れ目でプレイヤーを交代する
(function () {
  "use strict";

  var config = window.__festivalConfig || { title: "Gaming Gathering", sets: [] };
  var MAX_PLAYERS = 4;
  var GAME_TIMEOUT_SEC = 90 + 40; // 上限90秒 + タイトル・結果画面の分
  var LOAD_TIMEOUT_SEC = 15;
  var RESULT_WAIT_MS = 2800;
  var IDLE_TO_LOBBY_SEC = 90;

  var state = {
    screen: "lobby",
    setIndex: 0,
    players: 1,
    games: [],
    index: 0,
    results: [],
    watchdog: null,
    advanceTimer: null,
    lastInput: Date.now(),
    finalShownAt: 0,
    current: null, // 遊んでいる作品のタイトルと作者（作品から届いたもの）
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

  // ---------- プレイ ----------
  function startGame() {
    clearTimers();
    var path = "games/" + state.games[state.index];
    show("play");
    removeFrame();
    frame = document.createElement("iframe");
    frame.id = "frame";
    frame.title = "game";
    // 作品のコードが制作ページの保存データ（下書き・学籍番号）に触れないよう、sandbox の中で動かす。
    // 別オリジン扱いになるので、作品が無限ループで固まっても、この画面（自動スキップの見張り）は止まらない。
    // ファイルを直接開いた（file://）文化祭PCでは付けない: sandbox の中からは作品のファイルを読めなくなるため。
    // file:// ではもともとファイルごとに別オリジン扱いで、制作ページの保存データもないので、困らない
    if (location.protocol !== "file:")
      frame.setAttribute("sandbox", "allow-scripts allow-pointer-lock");
    frame.setAttribute("allow", "autoplay; gamepad");
    frame.onload = function () {
      frame.focus();
      try {
        frame.contentWindow.focus();
      } catch (_e) {
        // sandbox の中は別オリジン扱い。iframe 自体のフォーカスで十分
      }
    };
    frame.src = "runner.html?game=" + encodeURIComponent(path) + "&player=" + currentPlayer();
    document.body.appendChild(frame);
    // 読み込みに失敗して何も返ってこない場合に備える
    state.current = null;
    state.watchdog = setTimeout(function () {
      recordAndNext(skippedResult());
    }, LOAD_TIMEOUT_SEC * 1000);
  }

  function skippedResult() {
    var info = state.current || { title: state.games[state.index], author: "" };
    return { title: info.title, author: info.author, stars: 0, skipped: true };
  }

  function recordAndNext(result) {
    if (state.screen !== "play") return;
    clearTimers();
    state.results.push(result);
    state.advanceTimer = setTimeout(next, result.skipped ? 0 : RESULT_WAIT_MS);
  }

  function next() {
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
    clearTimeout(state.watchdog);
    clearTimeout(state.advanceTimer);
    state.watchdog = null;
    state.advanceTimer = null;
  }

  // ---------- 作品（iframe）からの連絡 ----------
  window.addEventListener("message", function (e) {
    var msg = e.data;
    if (!msg || msg.source !== "gg") return;
    if (!frame || e.source !== frame.contentWindow) return;
    if (msg.type === "ready") {
      state.current = { title: String(msg.title), author: String(msg.author) };
      clearTimeout(state.watchdog);
      state.watchdog = setTimeout(function () {
        recordAndNext(skippedResult());
      }, GAME_TIMEOUT_SEC * 1000);
    } else if (msg.type === "result") {
      recordAndNext({
        title: msg.title,
        author: msg.author,
        stars: Math.max(0, Math.min(3, Number(msg.stars) || 0)),
        cleared: Boolean(msg.cleared),
      });
    } else if (msg.type === "error") {
      console.warn("作品でエラー:", msg.title, msg.message);
      state.results.push({ title: msg.title, author: msg.author, stars: 0, skipped: true });
      clearTimers();
      state.advanceTimer = setTimeout(next, RESULT_WAIT_MS);
      state.screen = "play-error";
    } else if (msg.type === "admin") {
      admin(msg.action);
    }
  });

  function admin(action) {
    if (action === "lobby") {
      toLobby();
    } else if (action === "skip" && (state.screen === "play" || state.screen === "play-error")) {
      state.screen = "play";
      recordAndNext(skippedResult());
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
