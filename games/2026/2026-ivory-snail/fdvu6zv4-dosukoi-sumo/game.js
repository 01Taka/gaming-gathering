/* #GG-NOTES
変更点: なし
バグ修正: なし
改善案:
- やりたいこと: スタミナゲージを、左端を固定したまま横にのび縮みする棒にする
  妥協した点: box の x は中心の位置なので、毎フレーム w を変えたあと x も計算しなおして左端をそろえている
  ほしい機能: g.add.bar({ x, y, w, h, value, max, color }) のようなゲージ部品、または box に origin（基準点）を指定するオプション
- やりたいこと: 「直近1秒に何回押したか」で押す力を決める
  妥協した点: 押した時刻を配列にためて、毎フレーム古いものを捨てて数えている
  ほしい機能: g.input.pressCount("a", 1) のように、直近の連打回数を返すAPI
*/
GG.defineGame({
  // ---- ここから変えない（そのまま写す） ----
  api: 1,
  gameId: "fdvu6zv4",
  ver: 1,
  author: "2026-ivory-snail",

  // ---- ここから変えてよい ----
  title: "どすこい！かけひき相撲",
  slug: "dosukoi-sumo",
  howToPlay: "A連打で押す！B長押しで踏ん張る。相手の合図を見て使い分けよう",
  timeLimit: 35,
  background: "#3b2a1e",

  setup(g) {
    // ---- 背景・土俵 ----
    g.add.box({ x: 640, y: 40, w: 1280, h: 80, color: "#7a1f1f", layer: 0, hitbox: "none" }); // 吊り屋根
    g.add.box({ x: 640, y: 575, w: 1040, h: 110, color: "#c9a464", layer: 10, hitbox: "none" }); // 土俵
    g.add.box({ x: 640, y: 522, w: 1040, h: 8, color: "#f0e2c0", layer: 10, hitbox: "none" }); // 土俵の表面
    g.add.box({ x: 160, y: 508, w: 20, h: 26, color: "#7a5a2e", layer: 10, hitbox: "none" }); // 俵（左）
    g.add.box({ x: 1120, y: 508, w: 20, h: 26, color: "#7a5a2e", layer: 10, hitbox: "none" }); // 俵（右）
    g.add.box({ x: 615, y: 545, w: 6, h: 22, color: "white", layer: 10, hitbox: "none" }); // 仕切り線
    g.add.box({ x: 665, y: 545, w: 6, h: 22, color: "white", layer: 10, hitbox: "none" });

    // ---- 力士 ----
    this.player = g.add.emoji({ x: 565, y: 440, emoji: "🐻", size: 150, layer: 30, hitbox: "none" });
    this.cpu = g.add.emoji({ x: 715, y: 440, emoji: "🐗", size: 150, layer: 20, hitbox: "none" });

    // ---- 文字 ----
    this.pLabel = g.add.text({ x: 565, y: 320, text: "", size: 36, color: "white", layer: 50 });
    this.cLabel = g.add.text({ x: 715, y: 320, text: "", size: 40, color: "#ffdd55", layer: 50 });
    this.msg = g.add.text({ x: 640, y: 170, text: "はっけよい…", size: 56, color: "white", layer: 50 });
    g.add.text({ x: 900, y: 665, text: "A連打: 押す　B長押し: 踏ん張る", size: 28, color: "#ffe9b0", layer: 50 });

    // ---- スタミナゲージ ----
    g.add.text({ x: 150, y: 665, text: "スタミナ", size: 30, color: "white", layer: 50 });
    this.barLeft = 250;
    this.barMax = 320;
    g.add.box({ x: this.barLeft + this.barMax / 2, y: 665, w: this.barMax, h: 28, color: "#222222", layer: 50 });
    this.bar = g.add.box({ x: this.barLeft + this.barMax / 2, y: 665, w: this.barMax, h: 28, color: "#4caf50", layer: 50 });

    // ---- 状態 ----
    this.pos = 0; // -1 で自分の負け、+1 で自分の勝ち
    this.stamina = 100;
    this.tired = false;
    this.presses = [];
    this.lastPress = -9;
    this.stun = 0;
    this.elapsed = 0;
    this.started = false;
    this.goTime = 0;
    this.tachiaiDone = false;
    this.over = false;
    this.ended = false;
    this.result = null;
    this.msgId = 0;
    this.cs = "ready"; // 相手の状態
    this.ct = 0; // 相手の状態の残り時間
  },

  update(g, dt) {
    if (this.over) return;
    this.elapsed += dt;
    const e = this.elapsed;

    const say = (txt, sec) => {
      this.msg.text = txt;
      const id = ++this.msgId;
      g.wait(sec, () => {
        if (this.msgId === id) this.msg.text = "";
      });
    };

    // ---- 立ち合い ----
    if (!this.started) {
      if (e >= 1.2) {
        this.started = true;
        this.goTime = e;
        this.cs = "normal";
        this.ct = 1.5;
        g.sound.play("click");
        say("のこった！", 0.8);
      }
      return;
    }

    // ---- プレイヤーの入力 ----
    const bracing = this.stun <= 0 && g.input.isDown("b");
    let pushed = false;
    if (this.stun > 0) {
      this.stun -= dt;
    } else if (g.input.pressed("a") && !bracing) {
      pushed = true;
      this.presses.push(e);
      this.lastPress = e;
      this.stamina -= 3.5;
      if (!this.tachiaiDone) {
        this.tachiaiDone = true;
        if (e - this.goTime < 0.35) {
          this.pos += 0.08;
          g.sound.play("powerup");
          say("いい立ち合い！", 1);
        }
      }
    }

    // はたき中に押すと、前につんのめる
    if (pushed && this.cs === "hataki") {
      this.pos -= 0.22;
      this.stun = 1.0;
      this.presses = [];
      g.sound.play("hit");
      g.shake(1.5);
      say("はたかれた！ つんのめる…", 1.2);
      this.cs = "normal";
      this.ct = 1.2;
    }

    // 直近1秒の連打数 = 押す力
    this.presses = this.presses.filter((p) => e - p < 1);
    const rate = this.presses.length;

    // ---- スタミナ ----
    if (e - this.lastPress > 0.4) this.stamina += (bracing ? 35 : 12) * dt;
    this.stamina = Math.max(0, Math.min(100, this.stamina));
    if (this.stamina <= 0 && !this.tired) {
      this.tired = true;
      say("ヘトヘト… Bで息を整えよう", 1.5);
    }
    if (this.tired && this.stamina >= 40) this.tired = false;

    const pf = bracing || this.stun > 0 ? 0 : rate * (this.tired ? 0.35 : 1);

    // ---- 相手（CPU）の行動 ----
    this.ct -= dt;
    if (this.ct <= 0) {
      const s = this.cs;
      if (s === "push_warn") {
        this.cs = "push";
        this.ct = 1.6;
        g.sound.play("shoot");
      } else if (s === "push") {
        this.cs = "rest"; // ぶちかましの後は息切れする
        this.ct = 1.8;
      } else if (s === "hataki_warn") {
        this.cs = "hataki";
        this.ct = 0.5;
      } else if (s === "hataki") {
        if (bracing) {
          this.cs = "stun";
          this.ct = 1.6;
          g.sound.play("powerup");
          g.flash("white");
          say("見切った！ 今だ、押せ！", 1.4);
        } else {
          this.cs = "normal";
          this.ct = g.random(1.2, 2);
        }
      } else {
        const r = g.random();
        if (r < 0.4) {
          this.cs = "push_warn";
          this.ct = 0.7;
        } else if (r < 0.65) {
          this.cs = "hataki_warn";
          this.ct = 0.8;
        } else if (r < 0.8) {
          this.cs = "rest";
          this.ct = 1.5;
        } else {
          this.cs = "normal";
          this.ct = g.random(1.2, 2.2);
        }
      }
    }

    const basePower = { normal: 6, push_warn: 5, push: 12, rest: 1.5, hataki_warn: 5, hataki: 0, stun: 0 };
    const cf = basePower[this.cs] * (1 + e * 0.012) * (bracing ? 0.2 : 1);

    // ---- 押し合い ----
    this.pos += (pf - cf) * 0.045 * dt;

    // ---- 見た目 ----
    const cx = 640 + this.pos * 400;
    const wob = this.cs === "push" ? g.random(-3, 3) : 0;
    this.player.x = cx - 75;
    this.cpu.x = cx + 75 + wob;
    this.player.angle = this.stun > 0 ? 15 : bracing ? -8 : rate > 0 ? 10 : 0;
    if (this.cs === "push") this.cpu.angle = -12;
    else if (this.cs === "stun") this.cpu.angle = Math.sin(e * 20) * 15;
    else if (this.cs === "rest") this.cpu.angle = 8;
    else this.cpu.angle = -4;

    const cpuLabels = {
      normal: "",
      push_warn: "💢 来るぞ",
      push: "💢💢 ぶちかまし",
      rest: "💦",
      hataki_warn: "❗ はたき",
      hataki: "👋",
      stun: "😵",
    };
    this.cLabel.text = cpuLabels[this.cs];
    this.cLabel.x = this.cpu.x;

    if (this.stun > 0) this.pLabel.text = "😵";
    else if (bracing) this.pLabel.text = "🛡 踏ん張り";
    else if (this.tired) this.pLabel.text = "💦 ヘトヘト";
    else this.pLabel.text = "💪".repeat(Math.min(5, Math.floor(rate / 2)));
    this.pLabel.x = this.player.x;

    const w = Math.max(1, (this.barMax * this.stamina) / 100);
    this.bar.w = w;
    this.bar.x = this.barLeft + w / 2;
    this.bar.color = this.tired ? "#e53935" : this.stamina < 30 ? "#ff9800" : "#4caf50";

    // ---- 勝ち負け ----
    if (this.pos >= 1) {
      this.over = true;
      this.cpu.vx = 700;
      this.cpu.vy = -200;
      this.cpu.angle = 40;
      g.sound.play("explosion");
      g.shake(2);
      let stars = 1;
      if (e < 24) stars = 2;
      if (e < 16) stars = 3;
      this.result = { cleared: true, stars: stars };
      this.msg.text = "寄り切り！ 🐻の勝ち！";
      g.wait(1.2, () => {
        if (!this.ended) {
          this.ended = true;
          g.end(this.result);
        }
      });
    } else if (this.pos <= -1) {
      this.over = true;
      this.player.vx = -700;
      this.player.vy = -200;
      this.player.angle = -40;
      g.sound.play("hit");
      g.shake(2);
      this.result = { cleared: false, stars: 0 };
      this.msg.text = "押し出し… 🐗の勝ち";
      g.wait(1.2, () => {
        if (!this.ended) {
          this.ended = true;
          g.end(this.result);
        }
      });
    }
  },

  onTimeUp(g) {
    if (this.ended) return;
    this.ended = true;
    if (this.result) {
      g.end(this.result);
      return;
    }
    // 時間切れは判定：相手側に押し込んでいれば判定勝ち
    if (this.pos > 0) g.end({ cleared: true, stars: 1 });
    else g.end({ cleared: false, stars: 0 });
  },
});
