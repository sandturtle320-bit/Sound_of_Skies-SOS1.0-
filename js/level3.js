/* =========================================================
   level3.js　第 3 關：迴聲高塔（學習點：基礎音程與短旋律模仿）
   ---------------------------------------------------------
   一座往上爬的高塔，共三層：
     1. 遺跡學者 萊昂（星火奧德賽的角色）：答 2 題才放行（題目：音程、和弦）
     2. 每一層有一尊「迴聲石像」：走近它會先唱一段旋律，
        你照順序唱回去，每唱對一個音就升起一階樓梯
        第 1 尊：Do – Mi – Sol～（大三度＋小三度，就是 C 大三和弦；最後一個音兩拍）
        第 2 尊：Do – Re – Mi – Sol～（一步一步往上爬，最後跳一個三度）
        第 3 尊：Sol～ – Mi – Re – Do～～（往下走回家，像一句歌的結尾）
        每個音有長短（節奏）：長的音要撐比較久
     3. 爬到塔頂碰到光 → 通關 → 成功結局
   判斷音準都會忽略八度。
   ========================================================= */

Game.register('level3', makePlatformLevel({
  title: '第 3 關　迴聲高塔',
  worldW: 1600,
  worldH: 2200,
  moteColor: [255, 230, 240],
  start: { x: 120, y: 2000 },
  defaultHint: '走近迴聲石像，它會先唱一段旋律。仔細聽，再照順序唱回去，樓梯就會一階一階升起來！',
  fallHint: '沒關係，再爬一次！',
  intro: [
    { who: '音符精靈', text: '這裡是最後的迴聲高塔！塔裡的石像只會「唱」，不會說話。' },
    { who: '音符精靈', text: '石像唱什麼，你就照順序唱回去。這就是「模仿旋律」，也是學唱歌最重要的練習喔！' }
  ],

  build(L) {
    const slab = (x, y, w) => L.solids.push({ x, y, w, h: 40, slab: true });
    L.solids.push({ x: 0, y: 2000, w: 1600, h: 200 });   // 塔底
    slab(1240, 1500, 360);                                 // 第 2 層（右邊）
    slab(0, 1000, 460);                                    // 第 3 層（左邊）
    slab(1000, 500, 600);                                  // 塔頂（右邊）

    L.objects.push(
      Guardian({
        x: 380, y: 2000, island: 2, name: '遺跡學者 萊昂', sprite: 'leon',
        before: [
          { who: '遺跡學者 萊昂', text: '咦，有人來了？我是研究這座塔的學者萊昂。塔裡的石像只會用旋律回應人。' },
          { who: '遺跡學者 萊昂', text: '想上去的話，先讓我考考你兩題「音程」，看你聽不聽得懂石像的語言！' }
        ],
        after: [
          { who: '遺跡學者 萊昂', text: '厲害！石像唱什麼，你就照順序唱回去。我在下面幫你記錄旋律！' }
        ]
      }),
      // 第 1 尊：Do Mi Sol → 3 階樓梯通往第 2 層
      EchoStatue({
        x: 720, y: 2000, melody: [60, 64, 67], beats: [1, 1, 2],
        intro: '石像要唱了！聽聽看它唱的三個音，記住順序和長短：最後一個音比較長喔。',
        steps: [{ x: 880, y: 1880, w: 130 }, { x: 1010, y: 1755, w: 130 }, { x: 1140, y: 1630, w: 130 }]
      }),
      Checkpoint({ x: 1290, y: 1500 }),
      // 第 2 尊：Do Re Mi Sol → 4 階樓梯往左上通往第 3 層
      EchoStatue({
        x: 1420, y: 1500, melody: [60, 62, 64, 67], beats: [1, 1, 1, 2],
        intro: '這次有四個音！前面三個一步一步往上，最後一個跳得比較遠。',
        steps: [{ x: 1150, y: 1400, w: 130 }, { x: 950, y: 1285, w: 130 }, { x: 750, y: 1170, w: 130 }, { x: 560, y: 1080, w: 120 }]
      }),
      Checkpoint({ x: 120, y: 1000 }),
      // 第 3 尊：Sol Mi Re Do → 4 階樓梯往右上通往塔頂
      EchoStatue({
        x: 260, y: 1000, melody: [67, 64, 62, 60], beats: [2, 1, 1, 3],
        intro: '最後一尊！這次旋律往「下」走，第一個音和最後的 Do 都要拉長，像一句歌的結尾。',
        steps: [{ x: 540, y: 905, w: 110 }, { x: 670, y: 810, w: 110 }, { x: 800, y: 715, w: 110 }, { x: 920, y: 620, w: 110 }]
      }),
      Goal({ x: 1450, y: 500, island: 2, onClose: () => Game.go('ending') })
    );
    for (const [x, y] of [[180, 2000], [560, 2000], [1250, 2000], [1500, 2000], [1330, 1500], [1560, 1500],
                          [60, 1000], [400, 1000], [1100, 500], [1250, 500]]) {
      L.objects.push(Flower({ x, y }));
    }
  },

  // 背景：薰衣草色的天空、塔內的拱門與彩色圓窗（往上爬時有視差）
  drawBackground(L) {
    gradientBg([206, 186, 240], [255, 214, 226]);
    noStroke();
    const off = (L.cam.y * 0.4) % 360;
    for (let row = -1; row < 4; row++) {
      for (let i = 0; i < 6; i++) {
        const x = i * 240 - 40 - (L.cam.x * 0.3) % 240;
        const y = row * 360 - off + 80;
        fill(236, 180, 196);
        rect(x, y, 180, 330, 90, 90, 10, 10);
        fill(248, 210, 220);
        rect(x + 22, y + 26, 136, 290, 68, 68, 8, 8);
        const c = NOTE_COLORS[(i * 2 + row * 5 + 48) % 12];
        fill(c[0], c[1], c[2], 110);
        circle(x + 90, y + 110, 76);
        fill(255, 255, 255, 140);
        circle(x + 90, y + 110, 26);
      }
    }
    // 3D 迴聲高塔（遠景）：每唱完一尊石像，塔就轉一圈、亮起一圈光環
    const lit = L.objects.filter(o => o.melody && o.state === 'done').length;
    L.towerSpin = L.towerSpin || 0;
    L.towerSpin += (lit * Math.PI * 2 - L.towerSpin) * Math.min(1, deltaTime / 1000 * 1.2);
    R3D.drawBg(g => {
      g.translate(300, 40 + L.cam.y * 0.02, -350);
      R3D.tower(g, L.t * 0.12 + L.towerSpin, lit);
    });
  },

  // 地形畫法：玫瑰色石塊＋金色花邊
  drawSolid(r) {
    noStroke();
    fill(226, 150, 168);
    rect(r.x, r.y, r.w, r.h, 12);
    fill(255, 214, 150);
    rect(r.x - 4, r.y - 6, r.w + 8, 16, 8);
    fill(255, 186, 110);
    for (let x = r.x + 12; x < r.x + r.w - 8; x += 26) circle(x, r.y + 2, 7);
    if (r.slab) {
      fill(210, 130, 150);
      for (let x = r.x + 40; x < r.x + r.w - 20; x += 120) triangle(x, r.y + r.h, x + 30, r.y + r.h, x + 15, r.y + r.h + 26);
    }
  }
}));
