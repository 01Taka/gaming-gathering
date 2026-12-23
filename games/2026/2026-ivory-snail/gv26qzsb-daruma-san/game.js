/* #GG-NOTES
メッセージ:
- 「が」（5文字目）で止まる確率は40%にしました。多すぎる・少なすぎる場合は言ってください
- 溜めの時間（0.4〜0.7秒）と、その後の加速スピード（0.07秒/文字）も遊んで確かめてください
変更点:
- オニが「だるまさんが」のタイミングで一定確率で少し止まり、そのあとの「ころんだ」の読み上げ速度が急に速くなるフェイントを追加した（意図: 時々フェイントで「が」のタイミングで少し止まって急に読み上げ速度が上がるようにしたい）
バグ修正: なし
改善案: なし
*/
GG.defineGame({
  api: 1,
  gameId: "gv26qzsb",
  meta: {
    ver: 2,
    author: "2026-ivory-snail",
    title: "だるまさんがころんだ",
    slug: "daruma-san",
    howToPlay: "スペース長押しで進み、オニが振り向く前に離して止まり、時間内に赤い線のゴールをめざそう！",
  },
  imports: [],
  standIns: {},

  controls: "space",
  timeLimit: 30,
  background: "#f3e5ab",

  setup(g) {
    // 地面とゴールライン（背景・床）
    g.add.box({ x: g.width / 2, y: 580, w: g.width, h: 280, color: "#d7c49e", layer: 0, hitbox: "none" });
    g.add.box({ x: g.width / 2, y: 440, w: g.width, h: 8, color: "#b59d70", layer: 0, hitbox: "none" });
    // スタート線とゴール線
    g.add.box({ x: 140, y: 540, w: 10, h: 180, color: "#ffffff", layer: 10, hitbox: "none" });
    g.add.box({ x: 1040, y: 540, w: 16, h: 180, color: "#e63946", layer: 10, hitbox: "none" });

    // プレイヤー
    this.startX = 140;
    this.goalX = 1040;
    this.player = g.add.emoji({
      x: this.startX,
      y: 520,
      emoji: "🏃",
      size: 76,
      layer: 30,
      hitbox: 0.7,
    });
    this.player.flip = true;

    // オニ
    this.oni = g.add.emoji({
      x: 1140,
      y: 490,
      emoji: "👹",
      size: 110,
      layer: 20,
      hitbox: "none",
    });

    // 状態テキスト（セリフ・注意）
    this.chantText = g.add.text({
      x: g.width / 2,
      y: 160,
      text: "スペース長押しで進め！",
      size: 52,
      color: "#2b2d42",
      layer: 50,
      hitbox: "none",
    });

    this.subText = g.add.text({
      x: g.width / 2,
      y: 230,
      text: "",
      size: 32,
      color: "#e63946",
      layer: 50,
      hitbox: "none",
    });

    this.progressText = g.add.text({
      x: 160,
      y: 50,
      text: "のこり 90m",
      size: 32,
      color: "#2b2d42",
      layer: 50,
      hitbox: "none",
    });

    // ゲームの状態
    // phase: "ready" (後ろ向き・進める) -> "look" (こっちを見ている)
    this.phase = "ready";
    this.phaseTimer = 0;
    this.chantPhrase = "だるまさんがころんだ";
    this.chantIndex = 0;
    this.chantStepTime = 0.22;
    this.chantAccum = 0;
    this.isFeint = false;
    this.feintPauseDone = false;
    this.lookDuration = 1.6;
    this.isMoving = false;
    this.finished = false;
    this.bobTime = 0;

    // 最初のオニのセリフを開始
    this.startReadyPhase(g);
  },

  startReadyPhase(g) {
    this.phase = "ready";
    this.chantIndex = 0;
    this.chantAccum = 0;
    // ランダムでセリフの速さを少し変える
    this.chantStepTime = g.random(0.16, 0.28);
    // 40%の確率で「が」で止まってから急加速するフェイントにする
    this.isFeint = g.random() < 0.4;
    this.feintPauseDone = false;
    this.oni.text = "👤"; // 後ろ姿のイメージ
    this.oni.flip = false;
    this.subText.text = "";
    this.chantText.color = "#2b2d42";
    this.chantText.text = "だ";
    g.sound.play("click");
  },

  startLookPhase(g) {
    this.phase = "look";
    this.phaseTimer = 0;
    this.lookDuration = g.random(1.2, 2.0);
    this.oni.text = "👹"; // 正面を向く
    this.chantText.color = "#e63946";
    this.chantText.text = "だるまさんがころんだ！";
    this.subText.text = "止まれ！";
    g.sound.play("hit");
    g.flash("#ffdddd");
  },

  update(g, dt) {
    if (this.finished) return;

    const holdingSpace = g.input.isDown("space");
    const speed = 260;

    // プレイヤーの移動
    if (holdingSpace) {
      this.player.x += speed * dt;
      this.isMoving = true;
      this.bobTime += dt * 16;
      this.player.y = 520 - Math.abs(Math.sin(this.bobTime)) * 14;
      this.player.text = "🏃";
      this.player.flip = true;
    } else {
      this.isMoving = false;
      this.player.y = 520;
      this.player.text = "🧍";
      this.player.flip = false;
    }

    // のこり距離の表示
    const remain = Math.max(0, Math.ceil((this.goalX - this.player.x) / 10));
    this.progressText.text = "のこり " + remain + "m";

    // ゴール判定
    if (this.player.x >= this.goalX) {
      this.finished = true;
      this.player.x = this.goalX;
      this.chantText.color = "#2a9d8f";
      this.chantText.text = "ゴール！！";
      this.subText.text = "";
      g.sound.play("powerup");
      g.flash("#d8f3dc");

      let stars = 1;
      if (g.timeLeft >= 10) stars = 2;
      if (g.timeLeft >= 18) stars = 3;
      g.end({ cleared: true, stars: stars });
      return;
    }

    // オニのフェーズ進行
    if (this.phase === "ready") {
      this.chantAccum += dt;
      if (this.chantAccum >= this.chantStepTime) {
        this.chantAccum = 0;
        this.chantIndex += 1;
        if (this.chantIndex < this.chantPhrase.length) {
          this.chantText.text = this.chantPhrase.slice(0, this.chantIndex + 1);
          g.sound.play("click");

          // フェイント: 「が」（インデックス5）で少し止まり、その後の「ころんだ」を急加速させる
          if (this.isFeint && !this.feintPauseDone && this.chantIndex === 5) {
            this.feintPauseDone = true;
            this.chantStepTime = g.random(0.4, 0.7);
          } else if (this.isFeint && this.feintPauseDone && this.chantIndex === 6) {
            this.chantStepTime = 0.07;
          }
        } else {
          this.startLookPhase(g);
        }
      }
    } else if (this.phase === "look") {
      this.phaseTimer += dt;
      // 動いていたらアウト
      if (this.isMoving) {
        this.finished = true;
        this.chantText.color = "#e63946";
        this.chantText.text = "うごいた！！";
        this.subText.text = "アウト！";
        this.player.text = "😱";
        g.sound.play("explosion");
        g.shake(2);
        g.end({ cleared: false, stars: 0 });
        return;
      }

      if (this.phaseTimer >= this.lookDuration) {
        this.startReadyPhase(g);
      }
    }
  },

  onTimeUp(g) {
    if (this.finished) return;
    this.finished = true;
    this.chantText.color = "#e63946";
    this.chantText.text = "タイムアップ！";
    g.end({ cleared: false, stars: 0 });
  },
});
