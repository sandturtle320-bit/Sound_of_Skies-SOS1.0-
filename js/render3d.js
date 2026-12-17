/* =========================================================
   render3d.js　3D 機關與 3D 遠景（p5.js WEBGL 的 createGraphics）
   ---------------------------------------------------------
   遊戲主體是 2D；3D 的東西先畫在「另一張 3D 畫布」上，再貼回 2D 畫面。
   為了不讓瀏覽器開太多 3D 畫布，全部共用兩張：
     small：畫單一個機關（風車、水晶稜鏡），每個機關輪流用
     bg：畫遠景（遠方的浮島、迴聲高塔）
   開不起 WebGL 的裝置會自動略過 3D，遊戲照樣能玩。
   ========================================================= */

const R3D = (() => {
  let small = null, bg = null, failed = false;

  function buffer(kind) {
    if (failed) return null;
    try {
      if (kind === 'small' && !small) small = createGraphics(400, 400, WEBGL);
      if (kind === 'bg' && !bg) bg = createGraphics(960, 540, WEBGL);
    } catch (e) {
      failed = true;
      return null;
    }
    return kind === 'small' ? small : bg;
  }

  // 在 2D 畫面的 (x, y) 畫一個 3D 物件（size × size 大小）；painter(g) 負責畫
  function drawSmall(x, y, size, painter) {
    const g = buffer('small');
    if (!g) return false;
    g.reset();          // 清掉上一次的位移和燈光
    g.clear();
    g.noStroke();
    g.ambientLight(160, 150, 170);
    g.directionalLight(255, 245, 230, 0.3, 0.6, -0.7);
    g.push();
    painter(g);
    g.pop();
    image(g, x - size / 2, y - size / 2, size, size);
    return true;
  }

  // 畫 3D 遠景，貼滿 (x, y, w, h)
  function drawBg(painter, x = 0, y = 0, w = VW, h = VH) {
    const g = buffer('bg');
    if (!g) return false;
    g.reset();
    g.clear();
    g.noStroke();
    g.ambientLight(170, 160, 180);
    g.directionalLight(255, 240, 225, 0.4, 0.7, -0.6);
    g.push();
    painter(g);
    g.pop();
    image(g, x, y, w, h);
    return true;
  }

  /* ---------- 3D 模型 ---------- */

  // 低多邊形風車：塔身＋四片葉片（angle 是葉片轉到的角度）
  function windmill(g, angle, glow) {
    g.rotateX(-0.15);
    g.rotateY(-0.5);
    // 塔身（上窄下寬）
    g.push();
    g.translate(0, 70, 0);
    g.fill(250, 236, 220);
    g.cylinder(38, 150, 7, 1);
    g.translate(0, -95, 0);
    g.fill(230, 120, 120);
    g.rotateX(Math.PI);
    g.cone(52, 50, 7, 1);
    g.pop();
    // 葉片
    g.push();
    g.translate(0, -30, 42);
    g.rotateZ(angle);
    g.fill(255, 240, 200 - glow * 80);
    g.sphere(12, 6, 4);
    for (let k = 0; k < 4; k++) {
      g.rotateZ(Math.PI / 2);
      g.push();
      g.translate(0, -70, 0);
      g.fill(lerpColor(color(250, 250, 255), color(124, 214, 170), glow));
      g.box(30, 120, 4);
      g.pop();
    }
    g.pop();
  }

  // 12 面水晶稜鏡：每一面是一個唱名的顏色；rot 決定哪一面朝向玩家
  function prism(g, rot, pulse) {
    const R = 120, H = 190, step = Math.PI * 2 / 12;
    g.noLights();          // 不受燈光影響，顏色才會鮮豔；明暗自己算
    g.rotateX(-0.25);
    g.rotateY(rot);
    for (let i = 0; i < 12; i++) {
      const a1 = i * step, a2 = (i + 1) * step;
      const c = NOTE_COLORS[i];
      // 朝向玩家的面最亮，轉到側面、背面越來越暗
      const facing = Math.cos((i + 0.5) * step + rot);
      const k = 0.55 + 0.45 * Math.max(0, facing);
      g.fill(c[0] * k, c[1] * k, c[2] * k);
      g.beginShape();
      g.vertex(R * Math.sin(a1), -H / 2, R * Math.cos(a1));
      g.vertex(R * Math.sin(a2), -H / 2, R * Math.cos(a2));
      g.vertex(R * Math.sin(a2), H / 2, R * Math.cos(a2));
      g.vertex(R * Math.sin(a1), H / 2, R * Math.cos(a1));
      g.endShape(CLOSE);
    }
    // 上下兩個尖頂
    for (const s of [-1, 1]) {
      for (let i = 0; i < 12; i++) {
        const a1 = i * step, a2 = (i + 1) * step;
        const k = 0.75 + 0.25 * Math.max(0, Math.cos((i + 0.5) * step + rot));
        g.fill(255 * k, 246 * k, 255 * k);
        g.beginShape();
        g.vertex(R * Math.sin(a1), s * H / 2, R * Math.cos(a1));
        g.vertex(R * Math.sin(a2), s * H / 2, R * Math.cos(a2));
        g.vertex(0, s * (H / 2 + 70 + pulse * 10), 0);
        g.endShape(CLOSE);
      }
    }
  }

  // 遠方的小浮島
  function floatIsland(g, x, y, z, s, col, rot) {
    g.push();
    g.translate(x, y, z);
    g.scale(s);
    g.rotateY(rot);
    g.push();
    g.translate(0, 60, 0);
    g.fill(190, 150, 150);
    g.cone(100, 120, 7, 1);
    g.pop();
    g.fill(...col);
    g.cylinder(104, 16, 7, 1);
    g.push();
    g.translate(30, -35, 10);
    g.rotateX(Math.PI);
    g.fill(130, 200, 150);
    g.cone(20, 55, 5, 1);
    g.pop();
    g.pop();
  }

  // 迴聲高塔（遠景）：圓塔＋三圈光環，唱完一尊石像亮一圈
  function tower(g, rot, lit) {
    g.rotateX(-0.12);
    g.rotateY(rot);
    g.fill(236, 176, 196);
    g.cylinder(90, 520, 10, 1);
    // 窗戶
    for (let row = 0; row < 5; row++) {
      for (let k = 0; k < 10; k++) {
        g.push();
        g.rotateY(k * Math.PI / 5 + row * 0.3);
        g.translate(0, -200 + row * 100, 90);
        g.fill(NOTE_COLORS[(k + row * 3) % 12]);
        g.box(18, 34, 6);
        g.pop();
      }
    }
    // 三圈光環
    for (let i = 0; i < 3; i++) {
      g.push();
      g.translate(0, 180 - i * 170, 0);
      g.rotateX(Math.PI / 2);
      g.fill(i < lit ? color(255, 230, 150) : color(210, 170, 200));
      g.torus(104, 8, 16, 6);
      g.pop();
    }
    g.push();
    g.translate(0, -300, 0);
    g.rotateX(Math.PI);
    g.fill(190, 140, 220);
    g.cone(110, 90, 10, 1);
    g.pop();
  }

  return { drawSmall, drawBg, windmill, prism, floatIsland, tower };
})();
