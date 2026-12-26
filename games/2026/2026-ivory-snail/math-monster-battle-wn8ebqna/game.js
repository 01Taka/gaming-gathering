/* #GG-NOTES
メッセージ:
- 正解すると敵にダメージを与え、間違えると自分の体力が減ります
- 問題は足し算・引き算・掛け算からランダムに出ます
- 30秒以内に敵を倒せるか挑戦してください
変更点: なし
バグ修正: なし
改善案: なし
*/
GG.defineGame({
  api: 1,
  gameId: "wn8ebqna",
  meta: {
    ver: 1,
    author: "2026-ivory-snail",
    title: "数学モンスター討伐戦",
    slug: "math-monster-battle",
    description: "答えを選んで敵を倒すゲーム",
  },
  imports: [],
  standIns: {},

  controls: {
    click: "答えを選ぶ",
  },
  timeLimit: 30,
  background: "#17233f",

  setup(g) {
    this.playerHp = 5;
    this.enemyHp = 8;
    this.questionCount = 0;
    this.correctCount = 0;
    this.finished = false;

    g.setBackground("#17233f");

    // バトル画面
    g.add.box({
      x: 640, y: 360, w: 1280, h: 720,
      color: "#17233f", layer: 0,
    });

    g.add.text({
      x: 640, y: 65,
      text: "⚔️ 数学モンスターバトル ⚔️",
      size: 38, color: "#ffffff", layer: 50,
    });

    this.player = g.add.emoji({
      x: 260, y: 270,
      emoji: "🧙",
      size: 110, layer: 30,
      hitbox: 0.7,
    });

    this.enemy = g.add.emoji({
      x: 1020, y: 270,
      emoji: "👾",
      size: 120, layer: 30,
      hitbox: 0.7,
    });

    this.playerHpText = g.add.text({
      x: 260, y: 370,
      text: "❤❤❤❤❤",
      size: 30, color: "#ff5555", layer: 50,
    });

    this.enemyHpText = g.add.text({
      x: 1020, y: 370,
      text: "敵 HP: 8",
      size: 30, color: "#ffcc55", layer: 50,
    });

    this.questionText = g.add.text({
      x: 640, y: 465,
      text: "",
      size: 46, color: "#ffffff", layer: 50,
    });

    this.infoText = g.add.text({
      x: 640, y: 525,
      text: "正しい答えを選ぼう！",
      size: 25, color: "#aaddff", layer: 50,
    });

    this.buttons = [
      g.add.box({
        x: 420, y: 620, w: 300, h: 100,
        color: "#2878cc", layer: 20,
      }),
      g.add.box({
        x: 860, y: 620, w: 300, h: 100,
        color: "#2878cc", layer: 20,
      }),
    ];

    this.answerTexts = [
      g.add.text({
        x: 420, y: 620, text: "？",
        size: 42, color: "#ffffff", layer: 50,
      }),
      g.add.text({
        x: 860, y: 620, text: "？",
        size: 42, color: "#ffffff", layer: 50,
      }),
    ];

    this.nextQuestion(g);
  },

  nextQuestion(g) {
    const type = g.randomInt(0, 2);
    let a = g.randomInt(2, 20);
    let b = g.randomInt(2, 12);
    let answer = 0;
    let symbol = "+";

    if (type === 0) {
      answer = a + b;
      symbol = "+";
    } else if (type === 1) {
      if (a < b) {
        const temp = a;
        a = b;
        b = temp;
      }
      answer = a - b;
      symbol = "−";
    } else {
      a = g.randomInt(2, 10);
      b = g.randomInt(2, 9);
      answer = a * b;
      symbol = "×";
    }

    let wrong = answer + g.randomInt(1, 5) * (g.randomInt(0, 1) === 0 ? -1 : 1);
    if (wrong < 0 || wrong === answer) wrong = answer + 3;

    this.correctAnswer = answer;
    this.options = g.randomInt(0, 1) === 0
      ? [answer, wrong]
      : [wrong, answer];

    this.questionText.text = a + " " + symbol + " " + b + " = ？";
    this.answerTexts[0].text = String(this.options[0]);
    this.answerTexts[1].text = String(this.options[1]);
    this.questionCount += 1;
  },

  update(g, dt) {
    if (this.finished) return;

    if (g.input.pointer.pressed) {
      const px = g.input.pointer.x;
      const py = g.input.pointer.y;

      let selected = -1;

      if (
        px >= 270 && px <= 570 &&
        py >= 570 && py <= 670
      ) selected = 0;

      if (
        px >= 710 && px <= 1010 &&
        py >= 570 && py <= 670
      ) selected = 1;

      if (selected !== -1) {
        if (this.options[selected] === this.correctAnswer) {
          this.correctCount += 1;
          this.enemyHp -= 1;

          g.sound.play("hit");
          g.shake(0.3);

          this.infoText.text = "正解！攻撃成功！⚡";

          this.enemy.y = 240;
          g.wait(0.12, () => {
            if (this.enemy.alive) this.enemy.y = 270;
          });

          if (this.enemyHp <= 0) {
            this.finished = true;
            this.enemy.visible = false;
            this.questionText.text = "";
            this.infoText.text = "モンスターを倒した！";
            this.buttons.forEach((b) => b.visible = false);
            this.answerTexts.forEach((t) => t.visible = false);

            g.end({
              cleared: true,
              stars: this.correctCount >= 8 ? 3 :
                this.correctCount >= 6 ? 2 : 1,
              heading: "討伐成功！",
              score: this.correctCount + "問正解",
              message: "数学モンスター撃破！",
            });
            return;
          }
        } else {
          this.playerHp -= 1;
          g.sound.play("hit");
          g.shake(0.6);
          this.infoText.text = "不正解！反撃された！";

          if (this.playerHp <= 0) {
            this.finished = true;
            this.questionText.text = "";
            this.infoText.text = "体力がなくなった！";
            this.buttons.forEach((b) => b.visible = false);
            this.answerTexts.forEach((t) => t.visible = false);

            g.end({
              cleared: false,
              stars: 0,
              heading: "ゲームオーバー",
              score: this.correctCount + "問正解",
              message: "次はリベンジ！",
            });
            return;
          }
        }

        this.playerHpText.text =
          "❤".repeat(Math.max(0, this.playerHp));
        this.enemyHpText.text = "敵 HP: " + this.enemyHp;

        this.nextQuestion(g);
      }
    }
  },

  onTimeUp(g) {
    this.finished = true;

    const cleared = this.enemyHp <= 0;

    g.end({
      cleared: cleared,
      stars: cleared ? 3 : 0,
      heading: cleared ? "討伐成功！" : "時間切れ！",
      score: this.correctCount + "問正解",
      message: cleared ? "見事な計算力！" : "もう一度挑戦！",
    });
  },
});
