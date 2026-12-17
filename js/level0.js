/* =========================================================
   level0.js　第 0 座島：開嗓草原（學習點：照順序完成一次開嗓）
   ---------------------------------------------------------
   真正的開嗓順序，做成四個機關：
     1. 吐氣「嘶～」：吹散濃霧
     2. 哼鳴「嗯～」：輕輕哼（mp 以下），讓睡著的巨獸在夢裡飄走
     3. 滑音「嗚～↗」：從低音連續滑到高音，藤蔓花台升上高台
     4. 斷音「哈！」：每喊一聲跳一下，跳過一顆顆石頭
   這座島沒有守護者問答，是開嗓教學。
   ========================================================= */

Game.register('level0', makePlatformLevel({
  title: '第 0 座島　開嗓草原',
  worldW: 3900,
  worldH: 720,
  moteColor: [255, 255, 230],
  camMinY: -60,
  start: { x: 120, y: 600 },
  defaultHint: '開嗓的順序是：吐氣 → 哼鳴 → 滑音 → 斷音。一步一步來，喉嚨會越來越暖！',
  fallHint: '沒關係！在石頭邊緣喊「哈！」就會跳起來。',
  intro: [
    { who: '音符精靈', text: '出發前先來「開嗓」！就像運動前要暖身，唱歌前也要讓氣息和喉嚨暖起來。' },
    { who: '音符精靈', text: '順序是：吐氣「嘶～」→ 哼鳴「嗯～」→ 滑音「嗚～↗」→ 斷音「哈！」。卡住的時候點我，我會教你怎麼做。' },
    { who: '音符精靈', text: '用 ←→（A、D）走路，W 跳。往右走吧！' }
  ],

  build(L) {
    const G = 600;
    const solid = (x, y, w, h = 760 - y) => L.solids.push({ x, y, w, h });
    solid(0, G, 2010);             // 草原
    solid(2010, 300, 700);         // 高台（滑音藤蔓上來）
    solid(3420, 300, 480);         // 終點
    // 斷音石頭（只能喊「哈！」跳）
    // 哈石：一顆比一顆高，走不上去，一定要喊「哈！」跳
    for (const [x, y] of [[2830, 265], [2990, 230], [3150, 195], [3310, 160]]) solid(x - 60, y, 120);

    L.objects.push(
      FogWall({ x: 720, y: G, h: 320 }),
      SleepingBeast({ x: 1320, y: G }),
      SirenVine({ x: 1925, baseY: G, topY: 290, w: 150, range: 7 }),
      Checkpoint({ x: 2080, y: 300 }),
      Checkpoint({ x: 2660, y: 300 }),
      HaZone({ x1: 2640, x2: 3440, y: 300 }),
      Goal({ x: 3760, y: 300, onReach: () => Game.showWarmupClear() })
    );
    for (const [x, y] of [[200, G], [330, G], [480, G], [980, G], [1080, G], [1620, G], [1760, G],
                          [2200, 300], [2350, 300], [2500, 300], [3500, 300], [3620, 300]]) {
      L.objects.push(Flower({ x, y }));
    }
  },

  // 背景：晴朗的草原、遠山、3D 浮島（就是等一下要去的三座）
  drawBackground(L) {
    gradientBg([180, 225, 255], [235, 252, 225]);
    noStroke();
    for (let i = 5; i > 0; i--) {
      fill(255, 255, 230, 40);
      circle(1000 - L.cam.x * 0.05, 180, 100 + i * 50);
    }
    fill(255, 255, 240);
    circle(1000 - L.cam.x * 0.05, 180, 100);
    drawClouds(L.cam.x * 0.6 + L.t * 15, 200);
    R3D.drawBg(g => {
      const ox = -L.cam.x * 0.06;
      R3D.floatIsland(g, -330 + ox, -150 + Math.sin(L.t * 0.8) * 10, -500, 0.5, [124, 214, 170], L.t * 0.2);
      R3D.floatIsland(g, 120 + ox, -190 + Math.sin(L.t * 0.7 + 1) * 10, -700, 0.42, [255, 209, 102], L.t * 0.15 + 2);
      R3D.floatIsland(g, 520 + ox, -140 + Math.sin(L.t * 0.9 + 2) * 10, -600, 0.46, [255, 138, 128], L.t * 0.18 + 4);
    });
    // 遠方的綠色山丘
    fill(170, 215, 160);
    beginShape();
    vertex(-1500, 800);
    for (let x = -1500; x <= VW + 1500; x += 40) vertex(x, 470 + Math.sin((x + L.cam.x * 0.3) * 0.006) * 40);
    vertex(VW + 1500, 800);
    endShape(CLOSE);
    fill(140, 200, 140);
    beginShape();
    vertex(-1500, 800);
    for (let x = -1500; x <= VW + 1500; x += 40) vertex(x, 540 + Math.sin((x + L.cam.x * 0.5) * 0.009 + 1) * 30);
    vertex(VW + 1500, 800);
    endShape(CLOSE);
  },

  // 地形：草地＋泥土
  drawSolid(r) {
    noStroke();
    fill(196, 150, 110);
    rect(r.x, r.y, r.w, r.h + 200, 14, 14, 0, 0);
    fill(176, 130, 95);
    for (let x = r.x + 30; x < r.x + r.w - 40; x += 90) rect(x, r.y + 50, 40, 10, 5);
    fill(130, 200, 120);
    rect(r.x - 4, r.y - 8, r.w + 8, 22, 11);
    fill(160, 220, 140);
    for (let x = r.x + 8; x < r.x + r.w - 8; x += 22) triangle(x, r.y - 6, x + 6, r.y - 18, x + 12, r.y - 6);
  }
}));
