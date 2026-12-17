/* =========================================================
   scenes.js　標題（開場故事）、浮島選關、失敗結局
   （第 4 批會把選關換成 3D 浮空島；第 3 批會加上成功結局）
   ========================================================= */

/* ---------- 標題＋開場故事 ---------- */

const STORY = [
  { who: '旁白', text: '天空中漂浮著三座會回應歌聲的島嶼。很久以前，只要有人開口唱歌，島上的機關就會發光。' },
  { who: '旁白', text: '後來，大家漸漸不敢開口唱歌，浮島的光也一座一座熄滅了。' },
  { who: '旁白', text: '有一天，村裡的少女艾莉亞，聽見了浮島傳來微弱的歌聲。' },
  { who: '音符精靈', text: '艾莉亞，你好！我是音符精靈 ♪ 只要用你的聲音，就能重新點亮浮島。' },
  { who: '音符精靈', text: '覺得自己唱歌像在喊救命？別擔心，你的 SOS 我收到了！' },
  { who: '音符精靈', text: '不用擔心唱得好不好聽。穩穩地發聲、慢慢找到音，就是最棒的開始！' },
  { who: '音符精靈', text: '每座島的守護者會先考你兩題。不會的話可以叫我幫忙；答錯會消耗一顆「星光能量」，用完就要先休息喔。' }
];

Game.register('title', (() => {
  let btnStart = null, btnReset = null, btnFree = null, btnRhythm = null, t = 0, telling = false;
  return {
    virtual: true,
    enter() {
      t = 0;
      telling = false;
      Game.hud(false);
      Game.spiritButton(false);
    },
    update(dt) { t += dt; },
    draw() {
      gradientBg([150, 190, 255], [255, 220, 200]);
      drawClouds(t * 60);
      // 三座漂浮的小島剪影
      ISLANDS.forEach((isl, i) => {
        const x = 330 + i * 310, y = 470 + Math.sin(t * 1.2 + i) * 12;
        drawIslandShape(x, y, 0.8, isl.color, true);
      });
      // Logo（Gemini 設計）＋中文名＋一句 SOS 的由來
      const lg = Assets.logo;
      if (lg && lg.width) {
        const w = 680, h = w * lg.height / lg.width, bob = Math.sin(t * 1.5) * 4;
        image(lg, VW / 2 - w / 2, 36 + bob, w, h);
      }
      fill(80, 90, 140);
      textAlign(CENTER, CENTER);
      textSize(28);
      text('聲之浮島', VW / 2, 322);
      textSize(19);
      fill(110, 120, 160);
      text('唱歌像在喊救命？你的求救訊號，我們收到了 ♪', VW / 2, 358);
      if (!telling) {
        btnStart = drawButton('▶ 開始冒險', VW / 2 - 390, 590, 240, 64, true);
        btnRhythm = drawButton('🥁 節奏模式', VW / 2 - 120, 590, 240, 64);
        btnFree = drawButton('🎵 和聲練習', VW / 2 + 150, 590, 240, 64);
        btnReset = drawButton('重設進度', VW - 180, 650, 150, 44);
      }
      drawSpirit(VW / 2 + 470, 330);
    },
    pressed(x, y) {
      if (telling) return;
      if (inRect(x, y, btnStart)) {
        telling = true;
        Game.resetEnergy();
        // 第一次玩：故事後先去開嗓草原暖身
        Game.dialog(STORY, () => Game.go(Game.progress.warm ? 'select' : 'level0'));
      } else if (inRect(x, y, btnFree)) {
        Game.go('freemode');
      } else if (inRect(x, y, btnRhythm)) {
        Game.go('rhythm');
      } else if (inRect(x, y, btnReset)) {
        Game.resetProgress();
        UI.toast('進度已重設，從第 1 座島開始');
      }
    }
  };
})());

/* ---------- 浮島選關（2D 版，第 4 批換成 3D） ---------- */

// 畫一座浮島：草地＋倒三角岩石＋發光（解鎖時）
function drawIslandShape(x, y, s, col, lit) {
  push();
  translate(x, y);
  scale(s);
  noStroke();
  if (lit) {
    fill(col[0], col[1], col[2], 60);
    ellipse(0, 10, 300, 170);
  }
  fill(lit ? color(150, 120, 100) : color(170, 165, 175));
  beginShape();
  vertex(-120, 0); vertex(120, 0); vertex(40, 120); vertex(0, 160); vertex(-50, 110);
  endShape(CLOSE);
  fill(lit ? color(...col) : color(200, 200, 210));
  ellipse(0, 0, 250, 50);
  pop();
}

/* ---------- 浮島選關：3D 浮空島大廳（createGraphics(WEBGL)） ----------
   遊戲主體是 p5.js 2D；這裡另外開一張 3D 畫布，畫三座低多邊形浮空島，
   會慢慢漂浮、旋轉。點島嶼會拉近鏡頭再進入關卡。
   3D 開不起來的舊裝置，會自動改用 2D 的浮島。 */

Game.register('select', (() => {
  let t = 0, hits = [], btnPractice = null, btnStory = null, btnWarm = null, btnFree = null, btnRhythm = null;
  let g3d = null, use3d = true;
  let zoom = null;           // 點了島之後的拉近動畫 { i, t }
  const SPACING = 400;       // 三座島的間距（3D 單位≈像素）

  // 建立 3D 畫布（只建一次）
  function ensure3d() {
    if (g3d || !use3d) return;
    try {
      g3d = createGraphics(VW, VH, WEBGL);
      g3d.setAttributes && g3d.setAttributes('antialias', true);
    } catch (e) {
      use3d = false;          // 不支援 WebGL：改用 2D
    }
  }

  // 低多邊形的小樹
  function tree(g, x, z, s, col) {
    g.push();
    g.translate(x, -30 * s, z);
    g.fill(...col);
    g.rotateX(Math.PI);                  // p5 的圓錐尖端朝下，轉過來
    g.cone(18 * s, 50 * s, 5, 1);
    g.pop();
  }

  // 畫一座浮島：倒圓錐的岩石底＋草地頂＋每座島自己的建築
  function island3d(g, i, open, lift) {
    const isl = ISLANDS[i];
    const col = open ? isl.color : [190, 188, 200];
    const rock = open ? [176, 128, 112] : [160, 156, 168];
    g.push();
    g.translate((i - 1) * SPACING, -10 + lift, 0);
    g.rotateY(t * 0.25 + i * 2.1);
    // 岩石底（倒過來的圓錐，7 邊 → 低多邊形）
    g.push();
    g.translate(0, 75, 0);
    g.fill(...rock);
    g.cone(120, 150, 7, 1);
    g.pop();
    // 草地頂
    g.push();
    g.fill(...col);
    g.cylinder(125, 18, 7, 1);
    g.pop();
    // 建築
    if (i === 0) {
      // 氣息峽谷：中間裂開的兩塊懸崖＋風車
      g.fill(226, 140, 120);
      g.push(); g.translate(-50, -25, 0); g.box(70, 40, 120); g.pop();
      g.push(); g.translate(55, -35, 0); g.box(60, 60, 110); g.pop();
      g.push();
      g.translate(55, -100, 0);
      g.fill(240, 230, 240);
      g.cylinder(4, 70, 5, 1);
      g.translate(0, -35, 8);
      g.rotateZ(t * 2);
      for (let k = 0; k < 4; k++) { g.rotateZ(Math.PI / 2); g.push(); g.translate(0, -20, 0); g.box(6, 40, 2); g.pop(); }
      g.pop();
      tree(g, -80, 60, 0.9, [110, 190, 130]);
    } else if (i === 1) {
      // 音階神殿：四根柱子＋三角屋頂
      g.fill(255, 236, 210);
      for (const [x, z] of [[-40, -30], [40, -30], [-40, 30], [40, 30]]) {
        g.push(); g.translate(x, -45, z); g.cylinder(9, 80, 6, 1); g.pop();
      }
      g.push(); g.translate(0, -90, 0); g.fill(250, 190, 140); g.box(110, 14, 90); g.pop();
      g.push(); g.translate(0, -118, 0); g.rotateX(Math.PI); g.rotateY(Math.PI / 4); g.fill(255, 200, 120); g.cone(70, 40, 4, 1); g.pop();
      tree(g, 85, 55, 0.8, [120, 200, 140]);
    } else {
      // 迴聲高塔：細長的塔＋尖頂＋發光的頂端
      g.push(); g.translate(0, -85, 0); g.fill(236, 170, 190); g.cylinder(30, 150, 8, 1); g.pop();
      g.push(); g.translate(0, -180, 0); g.rotateX(Math.PI); g.fill(200, 140, 220); g.cone(40, 50, 8, 1); g.pop();
      g.push(); g.translate(0, -215, 0); g.fill(open ? color(255, 240, 170) : color(200, 200, 210)); g.sphere(10, 6, 4); g.pop();
      tree(g, -70, 50, 0.8, [150, 190, 220]);
    }
    g.pop();
  }

  function draw3d() {
    const g = g3d;
    g.reset();      // 清掉上一格的燈光和位移
    g.clear();
    g.push();
    // 拉近動畫：鏡頭往被點的島移過去
    if (zoom) {
      const k = Math.min(1, zoom.t / 0.8); // 0 → 1
      const kk = k * k * (3 - 2 * k);       // 慢 → 快 → 慢
      g.translate(-(zoom.i - 1) * SPACING * kk, 40 * kk, 420 * kk);
    }
    g.rotateX(-0.42);                   // 稍微從上往下看，看得到島的頂面
    g.ambientLight(150, 140, 160);
    g.directionalLight(255, 245, 230, 0.4, 0.8, -0.5);
    g.noStroke();
    ISLANDS.forEach((isl, i) => {
      const open = i < Game.progress.unlocked;
      island3d(g, i, open, Math.sin(t * 1.1 + i * 1.7) * 14);
    });
    g.pop();
    image(g, 0, 0, VW, VH);
  }

  return {
    virtual: true,
    enter() {
      t = 0;
      zoom = null;
      ensure3d();
      Game.hud(true, '浮島選關');
      document.getElementById('btnHome').classList.add('hidden');   // 已經在選關了
      Game.spiritButton(true);
      Game.spiritHint = () => Game.spiritSay('照順序點亮浮島吧！氣息峽谷練穩定和強弱，音階神殿練音高，迴聲高塔要模仿石像唱的旋律。');
    },
    update(dt) {
      t += dt;
      if (zoom) {
        zoom.t += dt;
        if (zoom.t > 0.8 && !zoom.gone) { zoom.gone = true; Game.go(ISLANDS[zoom.i].scene); }
      }
    },
    draw() {
      gradientBg([160, 200, 255], [255, 228, 210]);
      drawClouds(t * 40);
      // 已通關的島：背後的光暈
      ISLANDS.forEach((isl, i) => {
        if (Game.progress.stars[i] > 0 && !zoom) {
          const x = VW / 2 + (i - 1) * SPACING, y = 330 + Math.sin(t * 1.1 + i * 1.7) * 10;
          noStroke();
          for (let k = 3; k > 0; k--) {
            fill(isl.color[0], isl.color[1], isl.color[2], 40);
            ellipse(x, y, 260 + k * 40 + Math.sin(t * 2) * 10, 200 + k * 30);
          }
        }
      });
      if (use3d && g3d) draw3d();
      else ISLANDS.forEach((isl, i) => drawIslandShape(VW / 2 + (i - 1) * SPACING, 330, 1, isl.color, i < Game.progress.unlocked));

      // 2D 文字：標題、島名、星等、鎖
      fill(80, 90, 140);
      textAlign(CENTER, CENTER);
      textSize(40);
      text('選擇要前往的浮島', VW / 2, 80);
      hits = [];
      if (!zoom) ISLANDS.forEach((isl, i) => {
        const x = VW / 2 + (i - 1) * SPACING, y = 330;
        const open = i < Game.progress.unlocked;
        fill(80, 90, 140);
        textSize(30);
        text(`${i + 1}. ${isl.name}`, x, y + 200);
        textSize(18);
        fill(110, 120, 160);
        text(isl.learn, x, y + 236);
        textSize(30);
        const st = Game.progress.stars[i];
        fill(255, 196, 60);
        text('★'.repeat(st), x - (3 - st) * 15, y - 190);
        fill(210, 210, 225);
        text('★'.repeat(3 - st), x + st * 15, y - 190);
        if (!open) {
          textSize(44);
          text('🔒', x, y - 20);
        }
        hits.push({ x: x - 160, y: y - 220, w: 320, h: 480, i });
      });
      btnWarm = drawButton('🌱 開嗓草原', 30, 650, 200, 50, !Game.progress.warm);
      btnRhythm = drawButton('🥁 節奏模式', 250, 650, 200, 50);
      btnFree = drawButton('🎵 和聲練習', 470, 650, 200, 50);
      btnPractice = drawButton('🎤 練習室', VW - 400, 650, 170, 50);
      btnStory = drawButton('📖 重看故事', VW - 210, 650, 190, 50);
    },
    pressed(x, y) {
      if (zoom) return;
      for (const h of hits) {
        if (!inRect(x, y, h)) continue;
        if (h.i >= Game.progress.unlocked) UI.toast('先完成前一座浮島，這裡就會亮起來喔');
        else zoom = { i: h.i, t: 0 };
        return;
      }
      if (inRect(x, y, btnWarm)) Game.go('level0');
      if (inRect(x, y, btnFree)) Game.go('freemode');
      if (inRect(x, y, btnRhythm)) Game.go('rhythm');
      if (inRect(x, y, btnPractice)) Game.go('practice');
      if (inRect(x, y, btnStory)) Game.dialog(STORY, null);
    }
  };
})());

/* ---------- 失敗結局：溫和地休息 ---------- */

Game.register('fail', (() => {
  let from = 'select', btnRetry = null, btnBack = null, t = 0;
  return {
    virtual: true,
    enter(params) {
      from = params.from || 'select';
      t = 0;
      Game.hud(false);
      Game.spiritButton(false);
    },
    update(dt) { t += dt; },
    draw() {
      gradientBg([60, 70, 130], [150, 130, 190]);
      // 星星
      noStroke();
      for (let i = 0; i < 60; i++) {
        fill(255, 255, 255, 120 + 100 * Math.sin(t * 2 + i));
        circle((i * 211) % VW, (i * 97) % 420, 3);
      }
      // 月亮
      fill(255, 244, 200);
      circle(1050, 130, 110);
      fill(60, 70, 130);
      circle(1080, 110, 100);
      // 主角坐著休息
      drawIslandShape(VW / 2, 470, 1.2, [150, 170, 210], true);
      drawHero(VW / 2, 462, 'stop', 1);
      fill(255);
      textSize(30);
      text('z', VW / 2 + 70 + Math.sin(t * 2) * 6, 300 - (t * 20) % 40);
      drawSpirit(VW / 2 - 110, 330);
      fill(255);
      textAlign(CENTER, CENTER);
      textSize(42);
      text('星光能量用完了……', VW / 2, 110);
      textSize(26);
      text('今天先休息一下，明天再來挑戰吧！你的聲音已經比剛剛更穩了。', VW / 2, 175);
      btnRetry = drawButton('↻ 重新挑戰', VW / 2 - 290, 620, 260, 62, true);
      btnBack = drawButton('回到浮島', VW / 2 + 30, 620, 260, 62);
    },
    pressed(x, y) {
      if (inRect(x, y, btnRetry)) {
        Game.resetEnergy();
        Game.go(from === 'fail' ? 'select' : from);
      } else if (inRect(x, y, btnBack)) {
        Game.resetEnergy();
        Game.go('select');
      }
    }
  };
})());

/* ---------- 成功結局：三座浮島都亮起來了 ---------- */

const ENDING = [
  { who: '旁白', text: '最後一尊石像唱完，迴聲高塔的頂端亮起了光。三座浮島一座接著一座，重新發出光芒。' },
  { who: '旁白', text: '浮島的光聚集到艾莉亞身上——她的頭髮變成了橘金色，手中多了一盞星火燈籠。' },
  { who: '音符精靈', text: '你做到了！你用穩定的氣息走過峽谷、用準確的音高點亮神殿，還把石像的旋律一個音一個音唱了回去。' },
  { who: '音符精靈', text: '記得喔：唱歌不是比誰唱得好聽，而是願意開口、慢慢找到自己的聲音。' },
  { who: '音符精靈', text: '求救訊號解除！你的聲音，已經可以點亮整片天空了。' },
  { who: '音符精靈', text: '浮島會一直在這裡等你。想再練習的時候，隨時回來唱給我聽 ♪' }
];

Game.register('ending', (() => {
  let t = 0, talking = true, btnBack = null, btnAgain = null, flash = 0;
  // 覺醒：白光＋粒子，主角換成覺醒版
  function awaken() {
    flash = 1;
    Game.heroSet = 'aria_big';
    Game.burst(640, 340, [255, 220, 140], 90);
    Game.burst(640, 340, [255, 255, 255], 40);
    Assets.correct.play();
  }
  return {
    virtual: true,
    enter() {
      t = 0;
      talking = true;
      flash = 0;
      Game.heroSet = 'aria_small';
      Game.hud(false);
      Game.spiritButton(false);
      // 第 2 句旁白時覺醒：白光一閃，換成覺醒版艾莉亞
      let line = 0;
      setTimeout(() => {
        const lines = ENDING.map((l, i) => i === 1 ? { ...l } : l);
        Game.dialog(lines, () => { talking = false; });
        const orig = Game.dialogNext;
        Game.dialogNext = () => {
          line++;
          if (line === 1) awaken();
          orig();
        };
      }, 900);
    },
    update(dt) {
      t += dt;
      // 一直有彩色煙火
      if (Math.random() < dt * 3) {
        Game.burst(random(150, VW - 150), random(120, 320), NOTE_COLORS[Math.floor(random(12))], 30);
      }
    },
    draw() {
      gradientBg([255, 214, 236], [255, 240, 200]);
      drawClouds(t * 30, 220);
      // 三座發光的浮島
      ISLANDS.forEach((isl, i) => {
        const x = 300 + i * 340, y = 420 + Math.sin(t * 1.2 + i) * 12;
        drawIslandShape(x, y, 0.95, isl.color, true);
        fill(80, 90, 140);
        textAlign(CENTER, CENTER);
        textSize(22);
        text(isl.name, x, y + 180);
        fill(255, 196, 60);
        textSize(26);
        text('★'.repeat(Game.progress.stars[i]), x, y - 70);
      });
      drawHero(640, 412 + Math.sin(t * 1.2 + 1) * 12, 'stop', 1);
      drawSpirit(560, 290);
      Game.drawParticles(deltaTime / 1000);
      if (flash > 0) {
        flash = Math.max(0, flash - deltaTime / 1000 * 0.8);
        noStroke();
        fill(255, 252, 235, flash * 255);
        rect(-1500, -1000, VW + 3000, VH + 2000);
      }
      fill(80, 90, 140);
      textAlign(CENTER, CENTER);
      textSize(58);
      text('浮島重新發光了！', VW / 2, 110);
      if (!talking) {
        const total = Game.progress.stars.reduce((a, b) => a + b, 0);
        textSize(22);
        fill(110, 120, 160);
        text(`總共 ${total} / 9 顆星　剩下的星光能量：${Game.energy} 顆`, VW / 2, 175);
        btnBack = drawButton('回到浮島', VW / 2 - 290, 628, 260, 50, true);
        btnAgain = drawButton('↻ 從頭再玩一次', VW / 2 + 30, 628, 260, 50);
        textSize(15);
        fill(130, 140, 170);
        text(`${GAME_TITLE}　製作：沙龜　協作：Claude、Gemini　角色：艾莉亞、萊昂（星火奧德賽）`, VW / 2, 692);
        text('客串守護者：巴麻美（魔法少女小圓）、博麗靈夢（東方Project）　像素圖為同人作品，版權歸原作者所有', VW / 2, 711);
      }
    },
    pressed(x, y) {
      if (talking) return;
      if (inRect(x, y, btnBack)) Game.go('select');
      if (inRect(x, y, btnAgain)) {
        Game.heroSet = 'aria_small';
        Game.resetProgress();
        Game.resetEnergy();
        Game.go('title');
      }
    }
  };
})());
