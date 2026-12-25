/* #GG-NOTES
メッセージ:
- 脳トレの内容は指定されていなかったので、短時間で計算力を鍛えるゲームにしました。
- 30秒間で何問正解できるか挑戦してください。
変更点: なし
バグ修正: なし
改善案: なし
*/


GG.defineGame({
  api: 1,
  gameId: "y5c3bywi",
  meta: {
    ver: 1,
    author: "2023-kiwi-tide",
    title: "計算スピード脳トレ",
    slug: "quick-math",
    description: "30秒間で足し算・引き算の4択問題に挑戦！正解数を増やして、星3つを目指そう。",
  },
  imports: [],
  standIns: {},

  controls: {
    click: "答えを選ぶ"
  },
  timeLimit: 30,
  background: "#172554",

  setup(g) {
    this.score = 0;
    this.mistakes = 0;
    this.answer = 0;
    this.choiceTiles = [];

    g.add.text({
      x: 640,
      y: 90,
      text: "計算スピード脳トレ",
      size: 48,
      color: "#ffffff",
      layer: 50
    });

    g.add.text({
      x: 640,
      y: 170,
      text: "正しい答えを選ぼう！",
      size: 28,
      color: "#93c5fd",
      layer: 50
    });

    this.questionText = g.add.text({
      x: 640,
      y: 290,
      text: "",
      size: 64,
      color: "#ffffff",
      layer: 50
    });

    this.scoreText = g.add.text({
      x: 150,
      y: 50,
      text: "正解 0問",
      size: 30,
      color: "#facc15",
      layer: 50
    });

    this.feedbackText = g.add.text({
      x: 640,
      y: 365,
      text: "",
      size: 32,
      color: "#ffffff",
      layer: 50
    });

    const positions = [
      { x: 390, y: 475 },
      { x: 890, y: 475 },
      { x: 390, y: 600 },
      { x: 890, y: 600 }
    ];

    for (const pos of positions) {
      const box = g.add.box({
        x: pos.x,
        y: pos.y,
        w: 220,
        h: 100,
        color: "#2563eb",
        layer: 20
      });

      const label = g.add.text({
        x: pos.x,
        y: pos.y,
        text: "",
        size: 42,
        color: "#ffffff",
        layer: 50
      });

      this.choiceTiles.push({
        box: box,
        label: label,
        value: 0,
        x: pos.x,
        y: pos.y
      });
    }

    this.makeQuestion(g);
  },

  makeQuestion(g) {
    const operation = g.randomInt(0, 1);

    let a;
    let b;
    let answer;
    let symbol;

    if (operation === 0) {
      a = g.randomInt(1, 15);
      b = g.randomInt(1, 15);
      answer = a + b;
      symbol = "+";
    } else {
      a = g.randomInt(5, 20);
      b = g.randomInt(1, a);
      answer = a - b;
      symbol = "−";
    }

    this.answer = answer;

    this.questionText.text = a + " " + symbol + " " + b + " = ?";

    const choices = [answer];

    while (choices.length < 4) {
      const candidate = answer + g.randomInt(-5, 5);

      if (
        candidate >= 0 &&
        candidate <= 30 &&
        !choices.includes(candidate)
      ) {
        choices.push(candidate);
      }
    }

    for (let i = choices.length - 1; i > 0; i--) {
      const j = g.randomInt(0, i);
      const temp = choices[i];
      choices[i] = choices[j];
      choices[j] = temp;
    }

    for (let i = 0; i < 4; i++) {
      this.choiceTiles[i].value = choices[i];
      this.choiceTiles[i].label.text = String(choices[i]);
    }
  },

  update(g, dt) {
    if (!g.input.pointer.pressed) return;

    const pointer = g.input.pointer;

    for (const tile of this.choiceTiles) {
      const insideX = Math.abs(pointer.x - tile.x) <= 110;
      const insideY = Math.abs(pointer.y - tile.y) <= 50;

      if (insideX && insideY) {
        if (tile.value === this.answer) {
          this.score += 1;
          this.feedbackText.text = "正解！";
          this.feedbackText.color = "#4ade80";
          g.sound.play("coin");
        } else {
          this.mistakes += 1;
          this.feedbackText.text = "不正解！";
          this.feedbackText.color = "#f87171";
          g.sound.play("hit");
        }

        this.scoreText.text = "正解 " + this.score + "問";

        this.makeQuestion(g);
        break;
      }
    }
  },

  onTimeUp(g) {
    let stars = 0;

    if (this.score >= 10) stars = 1;
    if (this.score >= 15) stars = 2;
    if (this.score >= 20) stars = 3;

    g.end({
      cleared: this.score >= 10,
      stars: stars,
      heading: this.score >= 10 ? "クリア！" : "もう一度挑戦！",
      score: this.score + "問正解",
      message: "ミス " + this.mistakes + "回"
    });
  }
});
