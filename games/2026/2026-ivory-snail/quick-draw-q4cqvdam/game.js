/* #GG-NOTES
変更点: なし
バグ修正: なし
改善案: なし
*/
GG.defineGame({
  // ---- ここから変えない（そのまま写す） ----
  api: 1,
  gameId: "q4cqvdam",
  meta: {
    ver: 1,
    author: "2026-ivory-snail",
    title: "早押しダッシュ！",
    slug: "quick-draw",
    description: "合図が「！」に変わったらすぐ押そう。早すぎるとフライングで失敗！",
  },

  // ---- ここから変えてよい ----
  controls: { space: "早押し" },
  timeLimit: 30,
  background: "#1e293b",

  setup(g) {
    this.round = 1;
    this.maxRounds = 5;
    this.times = [];
    this.state = "waiting"; // waiting, ready, result, gameover
    this.readyTime = 0;
    this.timer = null;

    // 背景のリング演出
    this.ring = g.add.circle({
      x: g.width / 2,
      y: g.height / 2,
      r: 180,
      color: "#334155",
      layer: 0,
      hitbox: "none",
    });

    // 中央の合図用テキスト/絵文字
    this.signalEmoji = g.add.emoji({
      x: g.width / 2,
      y: g.height / 2 - 20,
      emoji: "⏳",
      size: 140,
      layer: 30,
      hitbox: "none",
    });

    this.messageText = g.add.text({
      x: g.width / 2,
      y: g.height / 2 + 120,
      text: "まって…",
      size: 48,
      color: "#f8fafc",
      layer: 50,
      hitbox: "none",
    });

    this.roundText = g.add.text({
      x: 130,
      y: 50,
      text: "1 / 5",
      size: 36,
      color: "#94a3b8",
      layer: 50,
      hitbox: "none",
    });

    this.scoreText = g.add.text({
      x: g.width - 200,
      y: 50,
      text: "記録: --",
      size: 36,
      color: "#38bdf8",
      layer: 50,
      hitbox: "none",
    });

    this.startRound = () => {
      if (this.timer) this.timer.stop();
      this.state = "waiting";
      this.ring.color = "#334155";
      this.ring.scale = 1;
      this.signalEmoji.text = "⏳";
      this.messageText.text = "まって…";
      this.messageText.color = "#f8fafc";
      this.roundText.text = this.round + " / " + this.maxRounds;
      g.setBackground("#1e293b");

      const delay = g.random(1.2, 3.8);
      this.timer = g.wait(delay, () => {
        if (this.state !== "waiting") return;
        this.state = "ready";
        this.readyTime = g.time;
        this.ring.color = "#ef4444";
        this.ring.scale = 1.25;
        this.signalEmoji.text = "❗";
        this.messageText.text = "今だ！！";
        this.messageText.color = "#fef08a";
        g.setBackground("#450a0a");
        g.flash("#ffffff");
        g.sound.play("powerup");
      });
    };

    this.startRound();
  },

  update(g, dt) {
    const pressed = g.input.pressed("a") || g.input.pointer.pressed;

    if (this.state === "waiting") {
      if (pressed) {
        // フライング
        if (this.timer) this.timer.stop();
        this.state = "result";
        this.ring.color = "#64748b";
        this.signalEmoji.text = "💦";
        this.messageText.text = "フライング！ 失敗";
        this.messageText.color = "#f87171";
        g.setBackground("#0f172a");
        g.shake(2);
        g.sound.play("hit");

        this.timer = g.wait(1.2, () => {
          g.end({ cleared: false, stars: 0 });
        });
      }
    } else if (this.state === "ready") {
      // リングを少しずつ脈動させる
      this.ring.scale = 1.2 + Math.sin(g.time * 25) * 0.08;

      if (pressed) {
        const reaction = g.time - this.readyTime;
        const ms = Math.round(reaction * 1000);
        this.times.push(ms);
        this.state = "result";

        this.ring.color = "#22c55e";
        this.ring.scale = 1.1;
        this.signalEmoji.text = ms < 250 ? "⚡" : "👍";
        this.messageText.text = ms + " ms";
        this.messageText.color = "#86efac";
        g.setBackground("#064e3b");
        g.sound.play("coin");
        g.shake(1);

        const avg = Math.round(
          this.times.reduce((sum, v) => sum + v, 0) / this.times.length
        );
        this.scoreText.text = "平均: " + avg + "ms";

        if (this.round >= this.maxRounds) {
          this.state = "gameover";
          this.timer = g.wait(1.2, () => {
            let stars = 1;
            if (avg <= 350) stars = 2;
            if (avg <= 260) stars = 3;
            g.end({ cleared: true, stars: stars });
          });
        } else {
          this.round += 1;
          this.timer = g.wait(1.1, () => {
            this.startRound();
          });
        }
      }
    }
  },

  onTimeUp(g) {
    if (this.times.length === 0) {
      g.end({ cleared: false, stars: 0 });
      return;
    }
    const avg = Math.round(
      this.times.reduce((sum, v) => sum + v, 0) / this.times.length
    );
    let stars = 0;
    if (this.times.length >= 3) stars = 1;
    if (this.times.length >= 5 && avg <= 350) stars = 2;
    if (this.times.length >= 5 && avg <= 260) stars = 3;
    g.end({ cleared: this.times.length >= 3, stars: stars });
  },
});
