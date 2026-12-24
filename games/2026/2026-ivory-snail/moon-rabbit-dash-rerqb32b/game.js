/* #GG-NOTES
メッセージ:
- Chromeの恐竜ゲームをそのまま写すのではなく、月夜の野原を走るうさぎのオリジナルゲームにしました
- 障害物に1回でも当たると失敗、30秒走りきるとクリアです。時間がたつほど速くなります
- おだんごを集めると星が増えます（クリアで星1、5個で星2、10個で星3）。障害物と障害物の間にあるおだんごは、取るか見送るかを考えるところです
- 着地の少し前にスペースを押しても、着地したときにジャンプするようにしました
- 速さや星の数がちょうどよいか、うさぎが右を向いて見えるか、遊んで確かめてください
変更点: なし
バグ修正: なし
改善案: なし
*/
GG.defineGame({
  api: 1,
  gameId: "rerqb32b",
  meta: {
    ver: 1,
    author: "2026-ivory-snail",
    title: "月夜のうさぎダッシュ",
    slug: "moon-rabbit-dash",
    description: "キノコや岩に当たらないようにジャンプして、おだんごを集めよう！",
  },
  imports: [],
  standIns: {},

  controls: { space: "ジャンプ" },
  timeLimit: 30,
  background: "#252850",

  setup(g) {
    // 最初の値に戻す
    this.speed = 480; // 地面が流れる速さ
    this.distance = 0;
    this.dango = 0;
    this.jumpUntil = -1; // この時刻までは、ジャンプの入力を覚えておく
    this.things = []; // 障害物とおだんご
    this.hills = [];
    this.grass = [];

    // 星と月
    for (let i = 0; i < 35; i++) {
      g.add.circle({
        x: g.randomInt(0, g.width),
        y: g.randomInt(20, 380),
        r: g.random(1, 3),
        color: "#fff6cc",
        layer: 0,
        hitbox: "none",
      });
    }
    g.add.circle({ x: 1000, y: 170, r: 75, color: "#ffe9a8", layer: 0, hitbox: "none" });

    // 遠くの丘（ゆっくり流れる）
    for (let i = 0; i < 5; i++) {
      const hill = g.add.circle({
        x: i * 400,
        y: 720,
        r: 240,
        color: i % 2 === 0 ? "#3b3f75" : "#343868",
        layer: 0,
        hitbox: "none",
      });
      this.hills.push(hill);
    }

    // 地面（上のはしは y = 600）
    g.add.box({ x: 640, y: 660, w: 1400, h: 120, color: "#3f7d6b", layer: 10, solid: true });

    // 地面の草もよう（速く流れる）
    for (let i = 0; i < 12; i++) {
      const blade = g.add.box({
        x: i * 120,
        y: g.randomInt(625, 700),
        w: g.randomInt(25, 60),
        h: 6,
        color: "#62a88c",
        layer: 10,
        hitbox: "none",
      });
      this.grass.push(blade);
    }

    // プレイヤー
    this.player = g.add.emoji({
      x: 240,
      y: 560,
      emoji: "🐇",
      size: 84,
      layer: 30,
      hitbox: { shape: "box", w: 44, h: 68 },
      blocked: true,
      gravity: 2600,
    });
    this.player.flip = true; // 右向きにする

    // 文字
    this.distanceText = g.add.text({
      x: 150,
      y: 90,
      text: "0 m",
      size: 36,
      color: "#ffffff",
      layer: 50,
      hitbox: "none",
    });
    this.dangoText = g.add.text({
      x: g.width - 150,
      y: 90,
      text: "🍡 0",
      size: 36,
      color: "#ffffff",
      layer: 50,
      hitbox: "none",
    });

    g.wait(0.6, () => this.spawnObstacle(g));
  },

  // 障害物を出して、次に出す時間を決める
  spawnObstacle(g) {
    const x = g.width + 80;
    const kind = g.pick(["mushroom", "rock", "double"]);

    if (kind === "rock") {
      this.addThing(g, x, 570, "🪨", 72, false);
    } else {
      this.addThing(g, x, 572, "🍄", 64, false);
      // 少し時間がたってから、2つ並んだキノコも出す
      if (kind === "double" && g.time > 6) {
        this.addThing(g, x + 52, 572, "🍄", 64, false);
      }
    }

    // 時間がたつほど、間かくを短くする
    const shorter = Math.min(0.3, g.time * 0.01);
    const next = g.random(1.25, 1.75) - shorter;

    // おだんごは「障害物の上」か「次の障害物との間」に出す
    const roll = g.random();
    if (roll < 0.4) {
      this.addThing(g, x, 425, "🍡", 52, true);
    } else if (roll < 0.8) {
      this.addThing(g, x + this.speed * next * 0.5, 440, "🍡", 52, true);
    }

    g.wait(next, () => this.spawnObstacle(g));
  },

  addThing(g, x, y, emoji, size, isDango) {
    const thing = g.add.emoji({
      x: x,
      y: y,
      emoji: emoji,
      size: size,
      layer: 20,
      hitbox: { shape: "circle", size: isDango ? 0.9 : 0.6 },
    });
    thing.vx = -this.speed;
    thing.data.dango = isDango;
    this.things.push(thing);
  },

  update(g, dt) {
    // だんだん速くする
    this.speed = 480 + g.time * 11;
    this.distance += (this.speed * dt) / 50;

    // ジャンプ（床に立っているときだけ）
    const p = this.player;
    if (g.input.pressed("space")) this.jumpUntil = g.time + 0.12;
    if (g.time < this.jumpUntil && p.touching.down) {
      p.vy = -1000;
      this.jumpUntil = -1;
      g.sound.play("jump");
    }

    // 背景を流す。左に出たら右へ戻す
    for (const hill of this.hills) {
      hill.x -= this.speed * 0.12 * dt;
      if (hill.x < -300) hill.x += 2000;
    }
    for (const blade of this.grass) {
      blade.x -= this.speed * dt;
      if (blade.x < -60) blade.x += 1440;
    }

    // 障害物とおだんご
    let crashed = false;
    for (const thing of this.things) {
      thing.vx = -this.speed;
      if (g.hit(thing, p)) {
        if (thing.data.dango) {
          this.dango += 1;
          g.sound.play("coin");
          thing.destroy();
        } else {
          crashed = true;
        }
      } else if (thing.x < -80) {
        thing.destroy();
      }
    }
    this.things = this.things.filter((thing) => thing.alive);

    this.distanceText.text = Math.floor(this.distance) + " m";
    this.dangoText.text = "🍡 " + this.dango;

    if (crashed) {
      g.sound.play("hit");
      g.shake();
      g.end({ cleared: false, stars: 0 });
    }
  },

  onTimeUp(g) {
    let stars = 1;
    if (this.dango >= 5) stars = 2;
    if (this.dango >= 10) stars = 3;
    g.sound.play("powerup");
    g.end({ cleared: true, stars: stars });
  },
});
