/* =========================================================
   level2.js　第 2 關：音階神殿（學習點：音高的相對概念與即時修正）
   ---------------------------------------------------------
   1. 神殿巫女 博麗靈夢：答 2 題才放行
   2. 音高升降台：唱越高平台升越高（Do 最低、Si 最高），把自己送上高台
   3. 音符燈：在燈下唱出 Do、Mi、Sol（± 半音，撐 1 秒），三盞全亮開門
   4. 一正一反的升降台：正向唱高會升、反向唱高會降；找到讓兩座一樣高的音跳過去，
      再在反向平台上唱 Do 把自己送上終點高台
   5. 3D 水晶稜鏡：唱不同的音，稜鏡轉到不同顏色的面；唱 La 讓光變藍，光之門才會開
   6. 滑音藤蔓：從低音連續滑到高音「嗚～↗」，花台升上最高的陽台 → 終點
   判斷音準都會忽略八度，男生女生用自己舒服的音域唱。
   ========================================================= */

Game.register('level2', makePlatformLevel({
  title: '第 2 關　音階神殿',
  worldW: 3600,
  worldH: 720,
  moteColor: [255, 236, 200],
  camMinY: -170,                 // 後段的高台比較高，鏡頭要能往上看
  start: { x: 120, y: 620 },
  defaultHint: '音階神殿的機關都認得「音高」。唱得越高，東西就升得越高；唱對指定的音，燈就會亮。',
  fallHint: '掉下去了也沒關係！站上升降台再唱一次，唱高一點平台就升高一點。',
  intro: [
    { who: '音符精靈', text: '這裡是音階神殿。神殿的機關會聽「音高」：唱得越高，平台升得越高！' }
  ],

  build(L) {
    const G = 620;
    const solid = (x, y, w, h = 760 - y) => L.solids.push({ x, y, w, h });
    solid(0, G, 850);              // 入口
    solid(1100, 330, 850);         // 高台（音符燈在這裡）
    solid(2540, 250, 1060);        // 終點高台
    L.solids.push({ x: 3440, y: 20, w: 160, h: 40 });   // 最上面的陽台（滑音藤蔓上去）

    const doLamp  = NoteLamp({ x: 1320, y: 170, midi: 60, name: 'Do' });
    const miLamp  = NoteLamp({ x: 1500, y: 170, midi: 64, name: 'Mi' });
    const solLamp = NoteLamp({ x: 1680, y: 170, midi: 67, name: 'Sol' });

    L.objects.push(
      Guardian({
        x: 450, y: G, island: 1, name: '博麗靈夢', sprite: 'reimu', facing: 1,
        before: [
          { who: '博麗靈夢', text: '又有人跑來闖神殿……我是博麗靈夢，這裡的巫女。' },
          { who: '博麗靈夢', text: '這座神殿的機關只聽得懂音高。先答兩題給我看看，答錯扣掉的星光就當作香油錢吧。' }
        ],
        after: [
          { who: '博麗靈夢', text: '嗯，還不錯嘛。前面那座平台會跟著你的音高升降，唱得越高、升得越高。' },
          { who: '博麗靈夢', text: '過去吧。啊，出口旁邊有賽錢箱，記得投一點喔。' },
          { who: '音符精靈', text: '站上平台唱歌：唱越高，平台升越高。唱到 Sol 左右，就跳得上高台！' }
        ]
      }),
      PitchLift({ x: 950, baseY: G, range: 320, w: 200, hintNote: 'Sol' }),
      Checkpoint({ x: 1240, y: 330 }),
      doLamp, miLamp, solLamp,
      LampDoor({ x: 1830, y: 330, h: 210, lamps: [doLamp, miLamp, solLamp] }),
      Checkpoint({ x: 1905, y: 330 }),
      // 一正一反：正向的唱高會升，反向的唱高會降。唱 Fa 左右兩座一樣高；
      // 跳到反向平台後唱 Do，它會升到和終點高台一樣高
      PitchLift({ x: 2080, baseY: 570, range: 260, w: 170, hintNote: 'Fa' }),
      PitchLift({ x: 2380, baseY: 610, range: 360, w: 200, hintNote: 'Do', invert: true }),
      // 3D 水晶稜鏡：唱 La 讓光變成藍色，光之門才會開
      PrismPuzzle({ x: 2850, y: 250, sourceX: 2620, gateX: 3160, gateH: 220, targetMidi: 69, targetName: 'La' }),
      SirenVine({ x: 3340, baseY: 250, topY: 4, w: 140, range: 7 }),
      Goal({ x: 3530, y: 20, island: 1 })
    );
    for (const [x, y] of [[180, G], [300, G], [650, G], [760, G], [1250, 330], [1420, 330], [1600, 330],
                          [2700, 250], [2990, 250], [3230, 250], [3470, 20]]) {
      L.objects.push(Flower({ x, y }));
    }
  },

  // 背景：桃粉色的天空、拱門長廊、彩色圓窗（有視差）
  drawBackground(L) {
    gradientBg([255, 196, 228], [255, 230, 205]);
    noStroke();
    fill(255, 250, 235, 160);
    circle(700 - L.cam.x * 0.05, 200, 260);
    drawClouds(L.cam.x * 0.5 + L.t * 10, 150);
    // 遠方的 3D 浮島（慢慢漂、慢慢轉，跟著鏡頭有一點視差）
    R3D.drawBg(g => {
      const ox = -L.cam.x * 0.06;
      R3D.floatIsland(g, -330 + ox, -120 + Math.sin(L.t * 0.8) * 10, -500, 0.55, [124, 214, 170], L.t * 0.2);
      R3D.floatIsland(g, 120 + ox, -170 + Math.sin(L.t * 0.7 + 1) * 10, -700, 0.45, [255, 209, 102], L.t * 0.15 + 2);
      R3D.floatIsland(g, 520 + ox, -100 + Math.sin(L.t * 0.9 + 2) * 10, -600, 0.5, [255, 138, 128], L.t * 0.18 + 4);
    });
    // 遠方拱門長廊
    for (let i = -1; i < 12; i++) {
      const x = i * 260 - (L.cam.x * 0.3) % 260;
      fill(236, 170, 170);
      rect(x, 150, 200, 700, 100, 100, 0, 0);
      fill(250, 205, 200);
      rect(x + 30, 200, 140, 700, 70, 70, 0, 0);
      // 彩色圓窗
      const c = NOTE_COLORS[(i + 24) % 12];
      fill(c[0], c[1], c[2], 120);
      circle(x + 100, 260, 70);
      fill(255, 255, 255, 120);
      circle(x + 100, 260, 30);
    }
    // 底下的紫色軟泥
    fill(196, 80, 190, 235);
    beginShape();
    vertex(-1500, 900);
    for (let x = -1500; x <= VW + 1500; x += 40) vertex(x, 700 + Math.sin(x * 0.02 + L.t * 1.5) * 8);
    vertex(VW + 1500, 900);
    endShape(CLOSE);
  },

  // 地形畫法：神殿石塊＋金色花紋
  drawSolid(r) {
    noStroke();
    fill(240, 170, 130);
    rect(r.x, r.y, r.w, r.h + 200, 10, 10, 0, 0);
    fill(220, 140, 115);
    for (let y = r.y + 50; y < r.y + r.h + 200; y += 60) {
      for (let x = r.x + ((y / 60) % 2) * 40; x < r.x + r.w - 20; x += 80) rect(x, y, 70, 4);
    }
    fill(255, 214, 150);
    rect(r.x - 6, r.y - 6, r.w + 12, 20, 8);
    fill(255, 186, 110);
    for (let x = r.x + 10; x < r.x + r.w - 10; x += 28) circle(x, r.y + 4, 8);
  }
}));
