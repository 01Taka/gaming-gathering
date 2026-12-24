/* #GG-NOTES
変更点: なし
バグ修正: なし
改善案:
- やりたいこと: スキルカードをマウスでクリックして選ぶ
  妥協した点: g.input.pointer の位置とカードの四角の範囲を自分で比べて、クリックされたかを判定した
  ほしい機能: obj.clicked（そのオブジェクトがクリックされた瞬間だけ true になるプロパティ）
- やりたいこと: 四角・絵文字・文字・タイマーバーを1枚のカードとしてまとめて出したり消したりする
  妥協した点: 部品を配列に入れて、1つずつ作って1つずつ destroy している
  ほしい機能: g.add.group({ x, y, children: [...] }) のように、まとめて動かしたり消したりできる入れ物
- やりたいこと: 大きな数字を「1.23億」のように見やすく表示する
  妥協した点: 万・億・兆…に変換する関数を setup の中で自分で作った
  ほしい機能: g.formatNumber(n) のような、大きな数字を短く表示する関数
*/
GG.defineGame({
  api: 1,
  gameId: "qximjse3",
  meta: {
    ver: 1,
    author: "2026-ivory-snail",
    title: "スキル爆増クリッカー",
    slug: "skill-boom-clicker",
    description: "💎を押して数字をふやそう！出てくるスキルを選んで、もっと速く",
  },

  controls: { click: "💎をたたく・カードを選ぶ" },
  timeLimit: 60,
  background: "#1d1b3a",

  setup(g) {
    this.score = 0;
    this.power = 1; // 1クリックで増える量
    this.mult = 1; // 倍率
    this.auto = 0; // 1秒あたりの自動クリック回数
    this.interest = 0; // 1秒ごとに今の数字の何割が増えるか
    this.feverTime = 0;
    this.round = 0;
    this.cards = [];
    this.cardLife = 3.2; // カードが出ている秒数
    this.cardTimer = 0;
    this.popups = [];
    this.goals = [1000000, 10000000, 50000000]; // ★1: 100万 ★2: 1000万 ★3: 5000万

    // 大きな数字を「1.23億」のように短くする
    const units = ["", "万", "億", "兆", "京", "垓", "秭", "穣", "溝", "澗", "正", "載", "極"];
    this.fmt = (n) => {
      if (n < 10000) return String(Math.floor(n));
      const i = Math.floor(Math.log10(n) / 4);
      if (i >= units.length) return n.toExponential(2);
      const v = n / Math.pow(10, i * 4);
      if (v < 100) return v.toFixed(2) + units[i];
      if (v < 1000) return v.toFixed(1) + units[i];
      return Math.floor(v) + units[i];
    };

    this.kinds = [
      { id: "power", emoji: "👊", name: "パワー", color: "#ffe3e3" },
      { id: "mult", emoji: "🚀", name: "倍率アップ", color: "#fff3c4" },
      { id: "auto", emoji: "🤖", name: "オート", color: "#dff3ff" },
      { id: "interest", emoji: "🏦", name: "利息", color: "#e3ffe6" },
      { id: "jackpot", emoji: "💰", name: "ジャックポット", color: "#ffe9cc" },
      { id: "fever", emoji: "🔥", name: "フィーバー", color: "#ffd9ec" },
    ];

    // 画面の部品
    this.core = g.add.emoji({ x: 640, y: 320, emoji: "💎", size: 190, layer: 30, hitbox: "circle" });
    this.scoreText = g.add.text({ x: 640, y: 70, text: "0", size: 64, color: "#ffffff", layer: 50, hitbox: "none" });
    this.rateText = g.add.text({ x: 640, y: 125, text: "", size: 24, color: "#c8c4ff", layer: 50, hitbox: "none" });
    this.feverText = g.add.text({ x: 640, y: 180, text: "🔥 フィーバー ×5 🔥", size: 34, color: "#ff7ab8", layer: 50, hitbox: "none" });
    this.feverText.visible = false;
    this.statText = g.add.text({ x: 640, y: 450, text: "", size: 26, color: "#ffffff", layer: 50, hitbox: "none" });
    this.starText = g.add.text({ x: 150, y: 45, text: "☆☆☆", size: 36, color: "#ffd84a", layer: 50, hitbox: "none" });
    this.goalText = g.add.text({ x: 150, y: 90, text: "", size: 22, color: "#ffffff", layer: 50, hitbox: "none" });

    // ふわっと浮かんで消える文字
    this.popup = (x, y, text, color, size) => {
      const t = g.add.text({ x, y, text, size, color, layer: 50, hitbox: "none" });
      t.vy = -110;
      t.data.life = 0.7;
      this.popups.push(t);
      if (this.popups.length > 25) this.popups.shift().destroy();
    };

    this.clearCards = () => {
      for (const c of this.cards) for (const part of c.parts) part.destroy();
      this.cards = [];
    };

    // スキルカードを3枚出す
    this.offer = () => {
      this.clearCards();
      this.round += 1;
      const r = this.round;
      const pool = this.kinds.slice();
      const keys = ["←", "↑", "→"];
      for (let i = 0; i < 3; i++) {
        const kind = pool.splice(g.randomInt(0, pool.length - 1), 1)[0];
        let value = 0;
        let desc = "";
        if (kind.id === "power") {
          value = 3 * Math.pow(2, r - 1); // 後半ほど大きい
          desc = "クリック +" + this.fmt(value);
        } else if (kind.id === "mult") {
          desc = "すべて ×2";
        } else if (kind.id === "auto") {
          value = 2 + r;
          desc = "自動 +" + value + "回/秒";
        } else if (kind.id === "interest") {
          value = 0.04;
          desc = "毎秒 4%ずつ増える";
        } else if (kind.id === "jackpot") {
          desc = "今の数字を2倍に！";
        } else if (kind.id === "fever") {
          desc = "6秒間 すべて×5";
        }
        const x = 340 + i * 300;
        const y = 585;
        const parts = [];
        parts.push(g.add.box({ x, y, w: 250, h: 200, color: kind.color, layer: 20, hitbox: "none" }));
        parts.push(g.add.emoji({ x, y: y - 45, emoji: kind.emoji, size: 60, layer: 20, hitbox: "none" }));
        parts.push(g.add.text({ x, y: y + 15, text: kind.name, size: 28, color: "#222222", layer: 50, hitbox: "none" }));
        parts.push(g.add.text({ x, y: y + 52, text: desc, size: 22, color: "#444444", layer: 50, hitbox: "none" }));
        parts.push(g.add.text({ x: x - 100, y: y - 78, text: keys[i], size: 26, color: "#555555", layer: 50, hitbox: "none" }));
        const bar = g.add.box({ x, y: y + 86, w: 230, h: 10, color: "#ff8a00", layer: 20, hitbox: "none" });
        parts.push(bar);
        this.cards.push({ parts, bar, kind: kind.id, value, x, y, name: kind.name });
      }
      this.cardTimer = this.cardLife;
      g.sound.play("click");
    };

    // スキルを選んだとき
    this.choose = (card) => {
      if (card.kind === "power") this.power += card.value;
      if (card.kind === "mult") this.mult *= 2;
      if (card.kind === "auto") this.auto += card.value;
      if (card.kind === "interest") this.interest += card.value;
      if (card.kind === "jackpot") this.score *= 2;
      if (card.kind === "fever") {
        this.feverTime = 6;
        g.setBackground("#4a1236");
      }
      g.sound.play("powerup");
      g.flash("#fff4c0");
      this.popup(card.x, card.y - 140, card.name + "！", "#ffe066", 40);
      this.clearCards();
    };

    g.wait(1.5, () => this.offer());
    g.every(5, () => this.offer());
  },

  update(g, dt) {
    // 💎が少しずつ元の大きさに戻る
    this.core.scale += (1 - this.core.scale) * Math.min(1, dt * 12);

    const p = g.input.pointer;
    let clicked = false;

    // マウスでカードを選ぶ / 💎をクリック
    if (p.pressed) {
      let onCard = false;
      for (const c of this.cards) {
        if (Math.abs(p.x - c.x) < 125 && Math.abs(p.y - c.y) < 100) {
          this.choose(c);
          onCard = true;
          break;
        }
      }
      if (!onCard && g.distance(this.core, p) < 100) clicked = true;
    }

    // キーでカードを選ぶ
    if (this.cards.length > 0) {
      const keyNames = ["left", "up", "right"];
      for (let i = 0; i < 3; i++) {
        if (g.input.pressed(keyNames[i]) && this.cards[i]) {
          this.choose(this.cards[i]);
          break;
        }
      }
    }
    if (g.input.pressed("a")) clicked = true;

    const fever = this.feverTime > 0 ? 5 : 1;

    if (clicked) {
      const gain = this.power * this.mult * fever;
      this.score += gain;
      this.core.scale = 1.15;
      g.sound.play("click");
      this.popup(
        this.core.x + g.random(-80, 80),
        this.core.y - 110,
        "+" + this.fmt(gain),
        fever > 1 ? "#ff7ab8" : "#ffe066",
        30,
      );
    }

    // 自動クリックと利息
    this.score += this.auto * this.power * this.mult * fever * dt;
    this.score += this.score * this.interest * dt;

    // フィーバー
    if (this.feverTime > 0) {
      this.feverTime -= dt;
      this.core.angle = Math.sin(g.time * 30) * 8;
      if (this.feverTime <= 0) {
        g.setBackground("#1d1b3a");
        this.core.angle = 0;
      }
    }
    this.feverText.visible = this.feverTime > 0;

    // カードの残り時間
    if (this.cards.length > 0) {
      this.cardTimer -= dt;
      const frac = Math.max(0, this.cardTimer / this.cardLife);
      for (const c of this.cards) {
        c.bar.w = 230 * frac;
        c.bar.color = frac < 0.3 ? "#ff3b3b" : "#ff8a00";
      }
      if (this.cardTimer <= 0) {
        this.clearCards();
        this.popup(640, 585, "見のがした…", "#aaaaaa", 32);
      }
    }

    // 浮かぶ文字を消していく
    for (const t of this.popups) {
      t.data.life -= dt;
      t.alpha = Math.max(0, t.data.life / 0.7);
      if (t.data.life <= 0) t.destroy();
    }
    this.popups = this.popups.filter((t) => t.alive);

    // 表示の更新
    const perClick = this.power * this.mult * fever;
    const perSec = this.auto * this.power * this.mult * fever + this.score * this.interest;
    this.scoreText.text = this.fmt(this.score);
    this.rateText.text = "1クリック +" + this.fmt(perClick) + "　　自動 +" + this.fmt(perSec) + "/秒";
    this.statText.text =
      "👊 " + this.fmt(this.power) +
      "　🚀 ×" + this.fmt(this.mult) +
      "　🤖 " + this.auto + "回/秒" +
      "　🏦 " + Math.round(this.interest * 100) + "%/秒";

    let reached = 0;
    for (const goal of this.goals) if (this.score >= goal) reached += 1;
    this.starText.text = "★".repeat(reached) + "☆".repeat(3 - reached);
    this.goalText.text = reached < 3 ? "次の★ " + this.fmt(this.goals[reached]) : "★★★ 達成！";
  },

  onTimeUp(g) {
    let stars = 0;
    for (const goal of this.goals) if (this.score >= goal) stars += 1;
    g.end({ cleared: stars >= 1, stars: stars });
  },
});
