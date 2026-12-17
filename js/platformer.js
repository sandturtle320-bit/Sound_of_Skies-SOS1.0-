/* =========================================================
   platformer.js　平台跳躍引擎＋會回應聲音的機關
   ---------------------------------------------------------
   makePlatformLevel(設定) 會做出一個關卡場景。關卡檔（level1.js…）只要寫：
     地形（solids）、機關（objects）、劇本台詞、配色
   機關一覽（都會回應麥克風）：
     Guardian     關主：走到面前會攔住你，答完 2 題才放行（題目從題庫抽）
     SoundBridge  聲波橋：用綠區的穩定長音讓橋延伸，停下來會慢慢縮回去
     WindVent     風口：站上去唱穩定長音，乘風往上飛
     PitchLift    音高升降台：唱越高（唱名越後面）平台升越高，忽略八度
     NoteLamp     音符燈：在附近唱對指定的音、撐 1 秒就點亮；同一組全亮就開門
     LampDoor     被音符燈鎖住的門
     ChargeGate   蓄力閘門：綠區撐滿幾秒就打開
     Checkpoint   重生點；Goal 終點
     Flower       裝飾花：被你的聲音碰到會開花，染上你唱的唱名的顏色
   ========================================================= */

/* ---------- 共用：唱名顏色（彩虹：Do 紅 → Si 紫） ---------- */
const NOTE_COLORS = [
  [255, 110, 110], [255, 140, 100], [255, 170, 90], [255, 200, 90], [255, 222, 90], [160, 220, 110],
  [110, 210, 150], [90, 205, 200], [100, 180, 235], [120, 150, 240], [150, 130, 235], [190, 120, 225]
];
function noteColor(midi) {
  if (midi == null) return [200, 200, 230];
  return NOTE_COLORS[((Math.round(midi) % 12) + 12) % 12];
}

/* ---------- 物理數值（可微調） ---------- */
const PHYS = {
  gravity: 2300,   // 重力
  walk: 300,       // 走路速度
  jump: 860,       // 跳躍初速（約跳 160px 高）
  pw: 46, ph: 112  // 主角的碰撞框（寬、高）
};
const GREEN = { min: 0.3, max: 0.75 };   // 音量綠區（和練習室一樣）

/* =========================================================
   1. 關卡工廠
   ========================================================= */

function makePlatformLevel(def) {
  // L 是這一關所有的狀態
  let L = null;

  function enter() {
    L = {
      def,
      solids: [],            // 靜態地形 {x, y, w, h, style}
      objects: [],           // 機關
      player: { x: def.start.x, y: def.start.y, vx: 0, vy: 0, onGround: false, facing: 1, coyote: 0, standOn: null },
      checkpoint: { x: def.start.x, y: def.start.y },
      cam: { x: 0, y: 0 },
      frozen: false,         // 對話、問答時不能動
      wrong: 0,              // 這一關答錯幾題
      cleared: false,
      t: 0,
      rings: [],             // 聲波
      ringTimer: 0,
      msg: '',
      msgPriority: 0
    };
    attachMsg(L);
    def.build(L);           // 關卡檔放地形和機關
    snapCamera();
    Game.hud(true, def.title);
    Game.spiritButton(true);
    Game.spiritHint = spiritHint;
    Controls.reset();
    if (def.intro) {
      L.frozen = true;
      Game.dialog(def.intro, () => { L.frozen = false; });
    }
  }

  // 音符精靈：找最近、有提示的機關
  function spiritHint() {
    let best = null, bestD = 700;
    for (const o of L.objects) {
      if (!o.hint || o.done) continue;
      const d = Math.abs(o.x - L.player.x) + Math.abs((o.y || L.player.y) - L.player.y) * 0.5;
      if (d < bestD) { bestD = d; best = o; }
    }
    if (best) Game.spiritSay(typeof best.hint === 'function' ? best.hint() : best.hint, best.refMidi ?? null);
    else Game.spiritSay(def.defaultHint || '往右邊前進吧！唱歌的時候，四周的東西都會回應你 ♪');
  }

  /* ---------- 每一格 ---------- */

  function update(dt) {
    L.t += dt;
    L.msg = '';
    L.msgPriority = 0;
    Controls.tick(dt);
    for (const o of L.objects) o.update && o.update(dt, L);
    if (!L.frozen && !L.cleared) movePlayer(dt);
    updateVoiceFx(dt);
    updateCamera(dt);
  }

  // 主角移動＋碰撞
  function movePlayer(dt) {
    const p = L.player;
    // 1. 站在會動的平台上：跟著平台一起移動
    if (p.standOn && p.standOn.dy !== undefined) {
      p.x += p.standOn.dx || 0;
      p.y += p.standOn.dy || 0;
    }
    // 2. 左右
    const dir = (Controls.right ? 1 : 0) - (Controls.left ? 1 : 0);
    p.vx = dir * PHYS.walk;
    if (dir) p.facing = dir;
    // 3. 跳（落地前 0.08 秒內按也算，比較好操作）
    p.coyote = p.onGround ? 0.08 : Math.max(0, p.coyote - dt);
    // 「哈！」跳躍區：這裡只能用聲音跳，每喊一聲就跳一下
    const inHa = L.objects.some(o => o.haZone && p.x > o.x1 && p.x < o.x2);
    if (L.lastOnsets === undefined) L.lastOnsets = Voice.state.onsets;
    const shouted = Voice.state.onsets > L.lastOnsets;
    L.lastOnsets = Voice.state.onsets;
    if (inHa) {
      Controls.clearJump();
      if (shouted && p.coyote > 0) {
        p.vy = -PHYS.jump;
        p.coyote = 0;
        L.haPops = (L.haPops || []).concat([{ x: p.x, y: p.y - 150, life: 1 }]);
      }
    }
    if (Controls.jumpWanted() && p.coyote > 0) {
      p.vy = -PHYS.jump;
      p.coyote = 0;
      Controls.clearJump();
    }
    // 4. 重力；在風口裡被風托著時，改由風決定上下速度
    if (p.windLift) { p.vy = p.windLift(p.vy, dt); p.windLift = null; }
    else p.vy = Math.min(p.vy + PHYS.gravity * dt, 1400);

    const rects = allSolids();
    const prev = hitBox(p.x, p.y);
    // 5. 先動 x，再動 y，分開處理碰撞
    p.x += p.vx * dt;
    for (const r of rects) {
      if (!overlap(hitBox(p.x, p.y), r)) continue;
      if (prev.r <= r.x + 2) p.x = r.x - PHYS.pw / 2;
      else if (prev.l >= r.x + r.w - 2) p.x = r.x + r.w + PHYS.pw / 2;
    }
    p.y += p.vy * dt;
    p.onGround = false;
    p.standOn = null;
    for (const r of rects) {
      if (!overlap(hitBox(p.x, p.y), r)) continue;
      const rTopBefore = r.py !== undefined ? r.py : r.y;
      if (prev.b <= rTopBefore + 4 || p.vy >= 0 && prev.b <= r.y + 18) {
        p.y = r.y;                        // 踩到上面
        p.vy = 0;
        p.onGround = true;
        p.standOn = r.owner || null;
      } else if (prev.t >= r.y + r.h - 4 && !r.oneWay) {
        // 撞到頭（浮空樓梯例外：從下面跳上來會穿過去，才不會被上一層的樓梯擋住）
        p.y = r.y + r.h + PHYS.ph;
        p.vy = Math.max(0, p.vy);
      }
    }
    // 6. 世界邊界；掉下去就回到重生點（不扣任何東西）
    p.x = constrain(p.x, PHYS.pw / 2, def.worldW - PHYS.pw / 2);
    if (p.y > def.worldH + 300) {
      p.x = L.checkpoint.x;
      p.y = L.checkpoint.y;
      p.vx = p.vy = 0;
      Game.spiritSay(def.fallHint || '沒關係，再試一次！');
    }
  }

  // 收集所有會擋路的東西：地形＋機關提供的碰撞框
  function allSolids() {
    const list = L.solids.slice();
    for (const o of L.objects) {
      if (o.solid) { const r = o.solid(); if (r) list.push(r); }
      if (o.solids) list.push(...o.solids());     // 一個機關有好幾塊（例如樓梯）
    }
    return list;
  }

  /* ---------- 聲波特效：唱歌時，從主角身上一圈圈噴出唱名顏色的聲波 ---------- */

  function updateVoiceFx(dt) {
    const p = L.player;
    if (Voice.state.active && !L.frozen) {
      L.ringTimer -= dt;
      if (L.ringTimer <= 0) {
        L.ringTimer = 0.14;
        const col = noteColor(Voice.state.midi);
        L.rings.push({ x: p.x, y: p.y - 70, r: 30, life: 1, col });
        // 小音符粒子
        if (Voice.state.midi != null) {
          Game.particles.push({ x: p.x, y: p.y - 80, vx: random(-120, 120), vy: random(-260, -120), life: 1, col });
        }
      }
      L.setMsg(currentVoiceMsg(), 1);
    }
    for (let i = L.rings.length - 1; i >= 0; i--) {
      const g = L.rings[i];
      g.r += dt * 380 * (0.4 + Voice.state.level);
      g.life -= dt * 1.4;
      if (g.life <= 0) L.rings.splice(i, 1);
    }
  }
  function currentVoiceMsg() {
    const m = Voice.state.midi;
    return m != null ? `♪ ${Voice.noteName(m)}` : '';
  }

  /* ---------- 鏡頭 ---------- */

  function camTarget() {
    const p = L.player;
    return {
      x: constrain(p.x - VW * 0.42, 0, Math.max(0, def.worldW - VW)),
      y: constrain(p.y - VH * 0.62, def.camMinY || 0, Math.max(0, def.worldH - VH))   // camMinY：鏡頭可以往上多看一點
    };
  }
  function updateCamera(dt) {
    const t = camTarget();
    L.cam.x += (t.x - L.cam.x) * Math.min(1, dt * 5);
    L.cam.y += (t.y - L.cam.y) * Math.min(1, dt * 4);
  }
  function snapCamera() { const t = camTarget(); L.cam.x = t.x; L.cam.y = t.y; }

  /* ---------- 畫面 ---------- */

  function draw() {
    def.drawBackground(L);                       // 背景（有視差）
    // 背景和前景之間加一層淡淡的霧：背景對比降低，角色和機關自然「跳」出來
    noStroke();
    fill(248, 246, 255, 70);
    rect(-10, -10, VW + 20, VH + 20);
    push();
    translate(-L.cam.x, -L.cam.y);
    for (const o of L.objects) o.drawBack && o.drawBack(L);
    for (const r of L.solids) def.drawSolid(r, L);
    for (const o of L.objects) o.draw && o.draw(L);
    // 聲波
    noFill();
    for (const g of L.rings) {
      stroke(g.col[0], g.col[1], g.col[2], 220 * g.life);
      strokeWeight(6 * g.life + 1);
      circle(g.x, g.y, g.r * 2);
    }
    noStroke();
    // 主角
    const p = L.player;
    let mode = Math.abs(p.vx) > 1 ? 'walk' : 'stop', prog = null;
    if (!p.onGround && !L.frozen) {
      if (p.vy < 0) { mode = 'jump'; prog = constrain(1 + p.vy / PHYS.jump, 0, 0.99); }   // 往上：跳躍的格數跟著高度走
      else if (p.vy > 150) mode = 'fall';
    }
    const tilt = !p.onGround ? constrain(p.vy / 4000, -0.12, 0.12) * p.facing : 0;
    drawHero(p.x, p.y, mode, p.facing, tilt, prog);
    // 唱歌時主角頭上的音符泡泡
    if (Voice.state.active && Voice.state.midi != null) {
      const col = noteColor(Voice.state.midi);
      fill(col[0], col[1], col[2]);
      circle(p.x + 40, p.y - 170, 46);
      fill(255);
      textAlign(CENTER, CENTER);
      textSize(17);
      text(Voice.noteName(Voice.state.midi), p.x + 40, p.y - 170);
    }
    drawSpirit(p.x - 70 * p.facing, p.y - 175);
    for (const h of (L.haPops || [])) {
      h.life -= deltaTime / 1000 * 1.5;
      h.y -= deltaTime / 1000 * 60;
      fill(255, 150, 90, 255 * Math.max(0, h.life));
      textAlign(CENTER, CENTER);
      textStyle(BOLD);
      textSize(40);
      text('哈！', h.x + 40, h.y);
      textStyle(NORMAL);
    }
    if (L.haPops) L.haPops = L.haPops.filter(h => h.life > 0);
    for (const o of L.objects) o.drawFront && o.drawFront(L);
    Game.drawParticles(deltaTime / 1000);
    pop();
    drawAmbience(L, def.moteColor);
    // 固定在畫面上的介面
    drawVolumeMeter(1214, 150, 300, GREEN.min, GREEN.max);
    drawGuide(L.msg);
  }

  return {
    virtual: true,
    usesVoice: true,
    usesMove: true,
    enter,
    update,
    draw,
    pressed() { },
    // 給機關用的小工具
    get L() { return L; }
  };
}

/* =========================================================
   2. 碰撞小工具
   ========================================================= */

function hitBox(x, y) {
  return { l: x - PHYS.pw / 2, r: x + PHYS.pw / 2, t: y - PHYS.ph, b: y };
}
function overlap(b, r) {
  return b.r > r.x && b.l < r.x + r.w && b.b > r.y && b.t < r.y + r.h;
}
// 主角在不在某個範圍附近
function playerNear(L, x, y, dx, dy = 400) {
  return Math.abs(L.player.x - x) < dx && Math.abs(L.player.y - y) < dy;
}

/* =========================================================
   3. 機關
   ========================================================= */

// 給 L 加一個「設定提示文字」的方法：優先度高的蓋掉低的
function attachMsg(L) {
  L.setMsg = (text, priority = 1) => {
    if (priority >= L.msgPriority) { L.msg = text; L.msgPriority = priority; }
  };
}

/* ---------- 關主：走到面前攔住你，答完 2 題放行 ---------- */
function Guardian(opts) {
  // opts: { x, y, island, name, before[], after[] }
  const o = { ...opts, done: false, talking: false, alpha: 255, lift: 0 };
  o.hint = '先和守護者說話，回答兩個問題才能過去。不會的題目可以按「問音符精靈」。';
  o.solid = () => o.done ? null : { x: o.x + 70, y: o.y - 400, w: 30, h: 400 };   // 光之柵欄
  o.update = (dt, L) => {
    if (o.done) { o.lift = Math.min(1, o.lift + dt); return; }
    if (!o.talking && L.player.x > o.x - 170 && Math.abs(L.player.y - o.y) < 200) {
      o.talking = true;
      L.frozen = true;
      Controls.reset();
      Game.dialog(o.before, () => {
        Quiz.start(o.name, Game.pickQuestions(o.island), w => {
          L.wrong += w;
          Game.dialog(o.after, () => {
            o.done = true;
            L.frozen = false;
            L.checkpoint = { x: o.x + 140, y: o.y };
          });
        });
      });
    }
  };
  o.draw = L => {
    if (o.sprite) drawSpriteSet(o.sprite, 'stand', o.x, o.y, o.facing || -1);   // 面向走過來的玩家（原圖已經朝左的設 facing: 1）
    else drawGuard(o.x, o.y - o.lift * 40, 255);
    if (!o.done) {
      // 光之柵欄
      noStroke();
      for (let i = 0; i < 5; i++) {
        fill(255, 236, 160, 90 + Math.sin(L.t * 4 + i) * 40);
        rect(o.x + 70 + i * 6, o.y - 400, 3, 400);
      }
      if (!o.talking) {
        fill(80, 90, 140);
        textAlign(CENTER, CENTER);
        textSize(30);
        text('!', o.x, o.y - 175 + Math.sin(L.t * 5) * 5);
      }
    }
  };
  return o;
}

/* ---------- 聲波橋：綠區的穩定長音讓橋延伸；停下來慢慢縮回 ---------- */
function SoundBridge(opts) {
  // opts: { x1, x2, y }
  const o = { ...opts, x: (opts.x1 + opts.x2) / 2, len: 0 };
  const total = opts.x2 - opts.x1;
  o.hint = '對著峽谷唱穩定的長音，音量待在綠區，聲波橋就會長出來。一邊唱一邊走過去；停下來橋會慢慢縮回去喔！';
  o.update = (dt, L) => {
    const near = L.player.x > o.x1 - 160 && L.player.x < o.x2 + 50 && Math.abs(L.player.y - o.y) < 250;
    const lv = Voice.state.level;
    const steady = Voice.state.active && lv >= GREEN.min && lv <= GREEN.max;
    // 有接風車的橋：風車轉得夠快（發電）才會長；沒接的橋：唱得穩就長
    const powered = o.generator ? o.generator.speed > 0.55 : steady;
    if (near && powered) o.len = Math.min(total, o.len + 300 * dt);
    else o.len = Math.max(0, o.len - (Voice.state.active ? 40 : 110) * dt);
    if (near) {
      if (o.generator && steady && !powered) L.setMsg(`風車加速中…保持穩定！${Math.round(o.generator.speed / 0.55 * 100)}%`, 2);
      else if (!Voice.state.active && o.len < total) L.setMsg(o.generator ? '唱穩定的長音，讓風車轉起來發電' : '唱一個穩定的長音，讓聲波橋長出來', 2);
      else if (Voice.state.active && lv < GREEN.min) L.setMsg('再大聲一點點 ↑ 橋才長得出來', 3);
      else if (Voice.state.active && lv > GREEN.max) L.setMsg('小聲一點點 ↓ 太大聲橋會不穩', 3);
    }
  };
  o.solid = () => o.len > 4 ? { x: o.x1, y: o.y, w: o.len, h: 22 } : null;
  o.draw = L => {
    noStroke();
    // 橋墩的發光點
    fill(150, 200, 255, 120);
    circle(o.x1, o.y + 10, 40);
    circle(o.x2, o.y + 10, 40);
    if (o.len <= 0) return;
    // 一節一節的光板，顏色跟著你唱的音
    const col = noteColor(Voice.state.midi);
    for (let x = 0; x < o.len; x += 36) {
      const w = Math.min(32, o.len - x);
      const a = 170 + Math.sin(L.t * 6 + x * 0.05) * 50;
      fill(col[0], col[1], col[2], a);
      rect(o.x1 + x, o.y, w, 18, 6);
      fill(255, 255, 255, a * 0.6);
      rect(o.x1 + x + 4, o.y + 3, w - 8, 4, 2);
    }
  };
  return o;
}

/* ---------- 風口：站在上方唱穩定長音，乘風往上飛 ---------- */
function WindVent(opts) {
  // opts: { x, y（風口地面）, w, top（最高飛到哪）}
  const o = { ...opts, power: 0 };
  o.hint = '站到風口上，唱一個穩定的長音就能乘風飛上去。音量待在綠區飛最穩；太小聲會慢慢往下掉。';
  o.update = (dt, L) => {
    const p = L.player;
    const inCol = Math.abs(p.x - o.x) < o.w / 2 + 10 && p.y <= o.y + 2 && p.y > o.top - 40;
    const lv = Voice.state.level;
    o.power += ((Voice.state.active ? 1 : 0) - o.power) * Math.min(1, dt * 4);
    if (inCol && Voice.state.active) {
      const inGreen = lv >= GREEN.min && lv <= GREEN.max;
      // 綠區：穩穩往上；不夠大聲：飄著慢慢降；太大聲：往上但會亂晃
      p.windLift = (vy, dt2) => {
        let target = inGreen ? -320 : lv < GREEN.min ? 90 : -320 + Math.sin(L.t * 25) * 260;
        if (p.y < o.top + 30) target = Math.max(target, 0);           // 到頂就停住
        return vy + (target - vy) * Math.min(1, dt2 * 6);
      };
      if (!inGreen) L.setMsg(lv < GREEN.min ? '再大聲一點點 ↑ 風才托得起你' : '小聲一點點 ↓ 風會亂吹', 3);
      else L.setMsg('乘風而上～保持住！', 2);
    } else if (inCol && p.onGround) {
      L.setMsg('站在風口上唱長音，就能飛起來', 2);
    }
  };
  o.drawBack = L => {
    // 往上吹的氣流線
    noFill();
    const h = o.y - o.top;
    for (let i = 0; i < 7; i++) {
      const k = ((L.t * (0.4 + o.power * 1.2) + i / 7) % 1);
      stroke(255, 255, 255, (60 + o.power * 140) * (1 - k));
      strokeWeight(3);
      const xx = o.x - o.w / 2 + (i + 0.5) * (o.w / 7) + Math.sin(L.t * 3 + i) * 6;
      line(xx, o.y - k * h, xx, o.y - k * h - 40);
    }
    noStroke();
  };
  o.draw = () => {
    noStroke();
    fill(120, 110, 150);
    rect(o.x - o.w / 2 - 10, o.y - 14, o.w + 20, 18, 8);
    fill(180, 230, 255, 150 + o.power * 100);
    rect(o.x - o.w / 2, o.y - 10, o.w, 8, 4);
  };
  return o;
}

/* ---------- 音高升降台：唱越高平台升越高（忽略八度，Do 最低、Si 最高） ---------- */
function PitchLift(opts) {
  // opts: { x, baseY（最低）, range（最多升高幾 px）, w, hintNote, invert }
  // invert = true 是「反向升降台」：唱越低升越高（Do 最高、Si 最低）
  const o = { ...opts, y: opts.baseY, py: opts.baseY, dx: 0, dy: 0, glow: 0 };
  const note = opts.hintNote || 'Sol';
  o.hint = opts.invert
    ? () => `這座是「反向」升降台：唱越低，它升越高！唱 ${note} 試試看。旁邊那座是正向的，兩座會往相反方向動，找一個讓它們一樣高的音再跳過去。`
    : () => `音高升降台：唱越高，平台升越高（Do 最低，Si 最高）。站上去唱 ${note} 左右，就能把自己送上去！`;
  o.refMidi = 60 + Math.max(0, Voice.NOTE_NAMES.indexOf(note));
  // 現在的唱名位置：0（Do）～ 11（Si），有小數
  const pcPos = m => ((m % 12) + 12) % 12;
  // 唱名位置 → 平台高度（正向：越高越上面；反向：越低越上面）
  const heightFor = pos => opts.invert
    ? (o.baseY - o.range) + (pos / 11) * o.range
    : o.baseY - (pos / 11) * o.range;
  o.update = (dt, L) => {
    const near = playerNear(L, o.x, o.baseY - o.range / 2, 420, 500);
    let target = o.baseY;
    if (near && Voice.state.active && Voice.state.midi != null) {
      target = heightFor(Math.min(pcPos(Voice.state.midi), 11.4));
      o.glow = Math.min(1, o.glow + dt * 4);
    } else {
      o.glow = Math.max(0, o.glow - dt * 2);
    }
    // 沒唱的時候慢慢降回去（給你一點時間跳）
    const speed = target < o.y ? 6 : 1.2;
    o.py = o.y;
    o.y += (target - o.y) * Math.min(1, dt * speed);
    o.dy = o.y - o.py;
    if (near && !Voice.state.active && L.player.standOn === o) {
      L.setMsg(opts.invert ? '反向平台：唱越「低」，它升越高！' : '唱歌讓平台升起來！唱越高，升越高', 2);
    }
  };
  o.solid = () => ({ x: o.x - o.w / 2, y: o.y, w: o.w, h: 26, py: o.py, owner: o });
  o.drawBack = () => {
    // 刻度柱：顯示每個唱名的高度
    noStroke();
    fill(255, 255, 255, 70);
    rect(o.x + o.w * 0.62 + 22, o.baseY - o.range, 8, o.range + 30, 4);
    for (let i = 0; i < 12; i++) {
      if ([1, 3, 6, 8, 10].includes(i)) continue;   // 只標白鍵的唱名
      const yy = heightFor(i);
      const c = NOTE_COLORS[i];
      fill(c[0], c[1], c[2], 200);
      circle(o.x + o.w * 0.62 + 26, yy, 26);
      fill(255);
      textAlign(CENTER, CENTER);
      textSize(10);
      text(Voice.NOTE_NAMES[i], o.x + o.w * 0.62 + 26, yy);
    }
  };
  o.draw = L => {
    const col = noteColor(Voice.state.active ? Voice.state.midi : null);
    noStroke();
    if (o.glow > 0) {
      fill(col[0], col[1], col[2], 90 * o.glow);
      ellipse(o.x, o.y + 40, o.w * 1.5, 90);
    }
    // 音階花台：你在唱的時候花會開；草地表面（原圖底部往上 132 px）就是站的地方
    const k = o.w * 1.25 / 296;
    push();
    if (opts.invert) tint(205, 180, 255);              // 反向平台偏紫色
    drawProp(o.glow > 0.5 ? 'flower_1' : 'flower_0', o.x, o.y + 132 * k, k);
    pop();
    if (opts.invert) {
      fill(150, 120, 200);
      rect(o.x - 38, o.y + 50, 76, 26, 9);
      fill(255);
      textAlign(CENTER, CENTER);
      textSize(15);
      text('⇅ 反向', o.x, o.y + 63);
    }
  };
  return o;
}

/* ---------- 巨石：要用 f（強）以上的大聲音撐 1.5 秒才震得碎 ---------- */
const LOUD = 0.8;   // 「大聲」的門檻（音量條上 f 以上）
function Boulder(opts) {
  // opts: { x, y（地面）, r（半徑）}
  const o = { ...opts, hp: 0, broken: false, shake: 0, debris: 0 };
  const k = 2.4 * opts.r / 294;                 // 巨石圖的縮放
  o.hint = '這顆巨石只怕「大聲」：音量要衝到音量條上的 f（強）以上，撐住 1.5 秒就會碎掉。唱歌不是只能小聲，強弱都是表現喔！';
  o.update = (dt, L) => {
    if (o.broken) { o.done = true; o.debris = Math.max(0, o.debris - dt * 1.1); return; }
    const near = Math.abs(L.player.x - o.x) < 340 && Math.abs(L.player.y - o.y) < 200;
    if (!near) return;
    const lv = Voice.state.level;
    const loud = Voice.state.active && lv >= LOUD;
    if (loud) {
      o.hp = Math.min(1, o.hp + dt / 1.5);
      o.shake = 1;
      // 碎石屑
      if (Math.random() < 0.3) Game.particles.push({ x: o.x + random(-o.r, o.r) * 0.6, y: o.y - o.r * 2 + random(20), vx: random(-120, 120), vy: random(-200, -60), life: 0.8, col: [190, 140, 120] });
    } else {
      o.shake = Math.max(0, o.shake - dt * 4);
    }
    if (!Voice.state.active) L.setMsg('巨石擋住了！用「大聲」的聲音把它震碎', 5);
    else if (!loud) L.setMsg('再大聲！要衝到 f 以上 ↑', 5);
    else L.setMsg(`震碎它！${Math.round(o.hp * 100)}%`, 5);
    if (o.hp >= 1) {
      o.broken = true;
      o.debris = 1;
      Assets.correct.play();
      Game.burst(o.x, o.y - o.r, [200, 150, 125], 70);
      Game.burst(o.x, o.y - o.r, [255, 220, 150], 30);
      Game.spiritSay('碎掉了！這就是 f（forte，強）的力量。接下來的橋又要回到穩定的中等音量喔。');
    }
  };
  o.solid = () => o.broken ? null : { x: o.x - o.r, y: o.y - o.r * 2, w: o.r * 2, h: o.r * 2 };
  o.draw = L => {
    if (o.broken) {
      // 碎掉的樣子留一下再淡出
      if (o.debris > 0) { push(); drawingContext.globalAlpha = Math.min(1, o.debris * 1.5); drawProp('boulder_2', o.x, o.y + 8, k); pop(); }
      return;
    }
    const sx = o.shake * random(-5, 5);
    noStroke();
    fill(0, 0, 0, 30);
    ellipse(o.x, o.y - 2, o.r * 2.3, 24);
    // 完整 → 裂開（震到一半以上）
    drawProp(o.hp >= 0.45 ? 'boulder_1' : 'boulder_0', o.x + sx, o.y + 8, k);
    // 「f」記號
    fill(150, 90, 90, 200);
    textAlign(CENTER, CENTER);
    textStyle(BOLDITALIC);
    textSize(34);
    text('f', o.x, o.y - o.r * 2 - 30 + Math.sin(L.t * 4) * 4);
    textStyle(NORMAL);
  };
  return o;
}

/* ---------- 音符燈：附近唱對指定的音、撐 1 秒就點亮 ---------- */
function NoteLamp(opts) {
  // opts: { x, y, midi, name, group }
  const o = { ...opts, lit: false, hold: 0, refMidi: opts.midi };
  o.hint = () => `這盞是「${o.name}」燈。在它附近唱 ${o.name}，撐 1 秒就會亮。我先唱給你聽 ♪（高低八度都可以）`;
  o.update = (dt, L) => {
    if (o.lit) { o.done = true; return; }
    const near = playerNear(L, o.x, o.y + 200, 260, 400);
    if (near && Voice.isOnTarget(o.midi, 0.5)) o.hold += dt;
    else o.hold = Math.max(0, o.hold - dt * 1.5);
    if (near && Voice.state.active && !o.lit) {
      const d = Voice.pcDiff(Voice.state.midi, o.midi);
      if (d !== null) {
        if (Math.abs(d) <= 0.5) L.setMsg(`${o.name}！保持住～`, 4);
        else L.setMsg(d < 0 ? `往 ${o.name} 再高一點點 ↑` : `往 ${o.name} 再低一點點 ↓`, 4);
      }
    } else if (near && !o.lit) L.setMsg(`在這裡唱出 ${o.name}`, 2);
    if (o.hold >= 1) {
      o.lit = true;
      Assets.correct.play();
      Game.burst(o.x, o.y, NOTE_COLORS[o.midi % 12], 50);
    }
  };
  o.draw = L => {
    const c = NOTE_COLORS[o.midi % 12];
    noStroke();
    // 亮了：燈罩後面一圈唱名顏色的光
    if (o.lit) {
      fill(c[0], c[1], c[2], 80 + Math.sin(L.t * 3) * 25);
      circle(o.x, o.y, 150);
      fill(c[0], c[1], c[2], 60);
      circle(o.x, o.y, 100);
    }
    // 街燈（燈罩中心在 o.y）：還沒亮的時候是暗的
    const H = 220, k = H / 299;
    push();
    if (!o.lit) tint(150, 145, 170);
    drawProp('lamp_a', o.x, o.y + H * (1 - 0.272), k);
    pop();
    // 唱名牌子
    fill(o.lit ? color(...c) : color(c[0], c[1], c[2], 150));
    rect(o.x - 34, o.y + 44, 68, 30, 15);
    fill(255);
    textAlign(CENTER, CENTER);
    textSize(18);
    text(o.name, o.x, o.y + 59);
    // 進度圈
    if (!o.lit && o.hold > 0) {
      noFill();
      stroke(80, 90, 140);
      strokeWeight(5);
      arc(o.x, o.y, 84, 84, -HALF_PI, -HALF_PI + TWO_PI * o.hold);
      noStroke();
    }
  };
  return o;
}

/* ---------- 被音符燈鎖住的門 ---------- */
function LampDoor(opts) {
  // opts: { x, y（地面）, h, group, lamps[] }
  const o = { ...opts, open: 0 };
  o.update = (dt, L) => {
    const all = o.lamps.every(l => l.lit);
    if (all && o.open < 1) {
      if (o.open === 0) Game.spiritSay('三盞燈都亮了！Do、Mi、Sol 一起就是明亮的 C 大三和弦 ✨');
      o.open = Math.min(1, o.open + dt * 0.7);
    }
    if (!all && Math.abs(L.player.x - o.x) < 160 && Math.abs(L.player.y - o.y) < 200) {
      L.setMsg('門被音符鎖住了：把附近的音符燈全部唱亮', 1);
    }
  };
  o.solid = () => o.open >= 1 ? null : { x: o.x - 30, y: o.y - o.h * (1 - o.open), w: 60, h: o.h * (1 - o.open) };
  o.draw = () => {
    noStroke();
    fill(210, 150, 130);
    rect(o.x - 50, o.y - o.h - 30, 100, 30, 12, 12, 0, 0);
    const h = o.h * (1 - o.open);
    fill(170, 110, 140);
    rect(o.x - 30, o.y - h, 60, h, 6);
    // 門上的三個小燈號
    o.lamps.forEach((l, i) => {
      const c = NOTE_COLORS[l.midi % 12];
      fill(l.lit ? color(...c) : color(120, 90, 110));
      if (h > 60) circle(o.x, o.y - h + 25 + i * 26, 18);
    });
  };
  return o;
}

/* ---------- 蓄力閘門：綠區撐滿幾秒就打開 ---------- */
function ChargeGate(opts) {
  // opts: { x, y（地面）, h, hold }
  const o = { ...opts, charge: 0, grace: 0, open: 0 };
  o.hint = '閘門要「蓄力」：用穩定的長音，讓音量條待在綠區 ' + opts.hold + ' 秒。不用很大聲，穩最重要！';
  o.update = (dt, L) => {
    if (o.open > 0) { o.open = Math.min(1, o.open + dt * 0.8); o.done = true; return; }
    const near = Math.abs(L.player.x - o.x) < 300 && Math.abs(L.player.y - o.y) < 200;
    if (!near) return;
    const lv = Voice.state.level;
    const inGreen = Voice.state.active && lv >= GREEN.min && lv <= GREEN.max;
    if (inGreen) { o.grace = 0.25; o.charge += dt; }
    else { o.grace -= dt; if (o.grace <= 0) o.charge = Math.max(0, o.charge - dt * 1.5); }
    if (!Voice.state.active) L.setMsg('對著閘門唱穩定的長音，替它蓄力', 3);
    else if (lv < GREEN.min) L.setMsg('再大聲一點點 ↑', 3);
    else if (lv > GREEN.max) L.setMsg('小聲一點點 ↓', 3);
    else L.setMsg(`蓄力中 ${o.charge.toFixed(1)} / ${o.hold} 秒`, 3);
    if (o.charge >= o.hold) {
      o.open = 0.01;
      Assets.correct.play();
      Game.burst(o.x, o.y - o.h / 2, [124, 214, 170], 60);
    }
  };
  o.solid = () => o.open >= 1 ? null : { x: o.x - 40, y: o.y - o.h * (1 - o.open), w: 80, h: o.h * (1 - o.open) };
  o.draw = L => {
    noStroke();
    fill(200, 190, 215);
    rect(o.x - 80, o.y - o.h - 40, 160, 44, 16);
    rect(o.x - 80, o.y - o.h, 30, o.h);
    rect(o.x + 50, o.y - o.h, 30, o.h);
    const k = o.open > 0 ? 1 : o.charge / o.hold;
    const h = o.h * (1 - o.open);
    fill(lerpColor(color(150, 140, 180), color(124, 214, 170), k));
    rect(o.x - 50, o.y - o.h, 100, h);
    // 蓄力條
    if (o.open === 0) {
      fill(255, 255, 255, 200);
      rect(o.x - 60, o.y - o.h - 70, 120, 14, 7);
      fill(124, 214, 170);
      rect(o.x - 60, o.y - o.h - 70, 120 * Math.min(1, k), 14, 7);
      fill(255, 255, 255, 160 + k * 90);
      textAlign(CENTER, CENTER);
      textSize(40);
      if (h > 80) text('♪', o.x, o.y - o.h + h / 2);
    }
  };
  return o;
}

/* ---------- 重生點 ---------- */
function Checkpoint(opts) {
  const o = { ...opts, on: false };
  o.update = (dt, L) => {
    if (!o.on && Math.abs(L.player.x - o.x) < 40 && Math.abs(L.player.y - o.y) < 60) {
      o.on = true;
      L.checkpoint = { x: o.x, y: o.y };
    }
  };
  o.draw = () => {
    noStroke();
    fill(150, 130, 160);
    rect(o.x - 3, o.y - 90, 6, 90);
    fill(o.on ? color(255, 206, 84) : color(220, 220, 235));
    triangle(o.x + 3, o.y - 90, o.x + 46, o.y - 76, o.x + 3, o.y - 62);
  };
  return o;
}

/* ---------- 終點：碰到就通關 ---------- */
function Goal(opts) {
  const o = { ...opts };
  o.update = (dt, L) => {
    if (!L.cleared && Math.abs(L.player.x - o.x) < 50 && Math.abs(L.player.y - o.y) < 120) {
      L.cleared = true;
      Game.burst(o.x, o.y - 80, [255, 220, 120], 80);
      if (o.onReach) setTimeout(o.onReach, 700);
      else setTimeout(() => Game.showClear(o.island, L.wrong, o.onClose), 700);
    }
  };
  o.draw = L => {
    // 傳送光門：後面一圈會呼吸的光
    noStroke();
    for (let i = 3; i > 0; i--) {
      fill(255, 236, 190, 40);
      ellipse(o.x, o.y - 95, 150 + i * 30 + Math.sin(L.t * 3) * 10, 150 + i * 30 + Math.sin(L.t * 3) * 10);
    }
    drawProp('portal', o.x, o.y + 6, 250 / 590);
  };
  return o;
}

/* ---------- 裝飾花：被聲音碰到會開花，染上唱名的顏色 ---------- */
function Flower(opts) {
  const o = { ...opts, bloom: 0, col: [255, 255, 255] };
  o.update = (dt, L) => {
    if (Voice.state.active && Voice.state.midi != null && playerNear(L, o.x, o.y, 260, 220)) {
      o.bloom = Math.min(1, o.bloom + dt * 2.5);
      o.col = noteColor(Voice.state.midi);
    }
  };
  o.drawBack = L => {
    noStroke();
    fill(110, 170, 120);
    rect(o.x - 2, o.y - 40, 4, 40);
    const r = 10 + o.bloom * 14;
    for (let i = 0; i < 5; i++) {
      const a = i / 5 * TWO_PI + L.t * 0.3;
      fill(lerpColor(color(230, 220, 235), color(...o.col), o.bloom));
      circle(o.x + Math.cos(a) * r * 0.6, o.y - 44 + Math.sin(a) * r * 0.6, r);
    }
    fill(255, 236, 160);
    circle(o.x, o.y - 44, 8);
  };
  return o;
}

/* ---------- 迴聲石像：先唱一段旋律，你照順序唱回去，每唱對一個音升起一階樓梯 ---------- */
function EchoStatue(opts) {
  // opts: { x, y（地面）, melody: [midi...], beats: [拍數...], steps: [{x, y, w}], intro }
  const n = opts.melody.length;
  const BEAT = 0.45;                                  // 一拍幾秒
  const beats = opts.beats || opts.melody.map(() => 1);
  const needHold = i => Math.max(0.4, beats[i] * BEAT * 0.8);   // 長的音要撐比較久
  const o = {
    ...opts,
    state: 'idle',        // idle 等你走近 → demo 石像唱 → listen 換你唱 → done 完成
    idx: 0,               // 已經唱對幾個音
    hold: 0,              // 目前這個音撐了幾秒
    demoI: -1,            // 示範唱到第幾個音
    timer: 0,
    silent: 0,            // 你安靜了幾秒（太久會自動再唱一次）
    flash: -1,            // 示範時正在亮的圓圈
    rise: opts.steps.map(() => 0),   // 每一階樓梯升起的程度 0～1
    met: false
  };
  const NAMES = Voice.NOTE_NAMES;
  const nameOf = m => NAMES[((m % 12) + 12) % 12];
  o.hint = () => {
    if (o.state === 'done') return '這尊石像的旋律完成了，爬上樓梯吧！';
    o.replay();
    return `我請石像再唱一次：${o.melodyText()}。「～」是比較長的音。仔細聽，照順序唱回去，高低八度都可以！`;
  };
  o.replay = () => {
    if (o.state === 'done') return;
    o.state = 'demo';
    o.demoI = -1;
    o.timer = 0.5;
    o.hold = 0;
  };
  o.melodyText = () => o.melody.map((m, i) => nameOf(m) + (beats[i] > 1 ? '～'.repeat(beats[i] - 1) : '')).join(' ');

  o.update = (dt, L) => {
    // 樓梯：唱對幾個音，就升起幾階
    for (let i = 0; i < n; i++) {
      const want = i < o.idx ? 1 : 0;
      o.rise[i] += (want - o.rise[i]) * Math.min(1, dt * 5);
    }
    if (o.state === 'done') { o.done = true; return; }
    const near = Math.abs(L.player.x - o.x) < 420 && Math.abs(L.player.y - o.y) < 260;

    if (o.state === 'idle') {
      if (near && !L.frozen) {
        if (!o.met && o.intro) Game.spiritSay(o.intro);
        o.met = true;
        o.replay();
      }
      return;
    }

    if (o.state === 'demo') {
      L.setMsg('🎵 仔細聽石像唱的旋律……', 4);
      o.timer -= dt;
      if (o.timer <= 0) {
        o.demoI++;
        if (o.demoI < n) {
          o.flash = o.demoI;
          const len = beats[o.demoI] * BEAT;
          Voice.playReference(o.melody[o.demoI], len * 0.9);
          o.timer = len + 0.2;
        } else {
          o.flash = -1;
          o.state = 'listen';
          o.silent = 0;
        }
      }
      return;
    }

    // listen：換你唱
    if (!near) return;
    const target = o.melody[o.idx];
    const tname = nameOf(target);
    if (Voice.isOnTarget(target, 0.5)) o.hold += dt;
    else o.hold = Math.max(0, o.hold - dt * 1.5);

    if (Voice.state.active) {
      o.silent = 0;
      const d = Voice.pcDiff(Voice.state.midi, target);
      if (d === null) L.setMsg(`第 ${o.idx + 1} 個音：${tname}`, 4);
      else if (Math.abs(d) <= 0.5) L.setMsg(beats[o.idx] > 1 ? `${tname}～這個音比較長，撐住！` : `${tname}！就是它～`, 4);
      else L.setMsg(d < 0 ? `第 ${o.idx + 1} 個音是 ${tname}：再高一點點 ↑` : `第 ${o.idx + 1} 個音是 ${tname}：再低一點點 ↓`, 4);
    } else {
      o.silent += dt;
      L.setMsg(`換你了！照順序唱回去（第 ${o.idx + 1} 個音：${tname}）`, 4);
      if (o.silent > 6) { o.silent = 0; o.replay(); }       // 安靜太久，石像再唱一次
    }

    if (o.hold >= needHold(o.idx)) {
      o.idx++;
      o.hold = 0;
      const st = o.steps[o.idx - 1];
      Game.burst(st.x, st.y, noteColor(target), 30);
      if (o.idx >= n) {
        o.state = 'done';
        Assets.correct.play();
        Game.burst(o.x, o.y - 120, [255, 236, 160], 60);
        Game.spiritSay(`唱對了！${o.melodyText()}，樓梯全部升起來了 ✨`);
      } else {
        Voice.playReference(target + 12, 0.15);                // 輕輕「叮」一聲
      }
    }
  };

  // 樓梯的碰撞框：升起超過一半才踩得上去
  o.solids = () => o.steps.map((s, i) => {
    if (o.rise[i] < 0.5) return null;
    const yy = s.y + (1 - o.rise[i]) * 140;
    return { x: s.x - s.w / 2, y: yy, w: s.w, h: 26, oneWay: true };   // 浮空樓梯：從下面跳上來不會撞頭
  }).filter(Boolean);

  o.drawBack = L => {
    // 樓梯：浮空石板，顏色是對應的唱名
    o.steps.forEach((s, i) => {
      const r = o.rise[i];
      const yy = s.y + (1 - r) * 140;
      const c = noteColor(o.melody[i]);
      noStroke();
      fill(255, 255, 255, 40 + 40 * Math.sin(L.t * 2 + i));
      rect(s.x - s.w / 2, s.y, s.w, 26, 10);                   // 樓梯的位置（虛線框）
      if (r < 0.02) return;
      fill(c[0], c[1], c[2], 60 * r);
      ellipse(s.x, yy + 30, s.w * 1.3, 40);
      fill(232, 190, 200, 255 * r);
      rect(s.x - s.w / 2, yy, s.w, 26, 10);
      fill(c[0], c[1], c[2], 255 * r);
      rect(s.x - s.w / 2 + 8, yy + 6, s.w - 16, 8, 4);
    });
  };

  o.draw = L => {
    const x = o.x, y = o.y;
    noStroke();
    // 石像：示範（在唱）和完成時換成「唱歌」的樣子，完成後身後發光
    const singing = o.state === 'demo' || o.state === 'done';
    const glow = o.state === 'done' ? 1 : (o.state === 'demo' ? 0.6 : 0.15);
    fill(255, 236, 180, 90 * glow);
    ellipse(x, y - 120, 230, 250);
    const k = 240 / 360;                              // 石像高 240 px
    drawProp(singing ? 'statue_sing' : 'statue_idle', x, y + 4, k);
    // 旋律：頭上一排膠囊，一個音一顆（長的音畫成比較長的膠囊）
    const ws = beats.map(b => 30 + (b - 1) * 24);
    const total = ws.reduce((a, b) => a + b, 0) + (n - 1) * 8;
    const rowY = y - 370;
    fill(255, 255, 255, 170);
    rect(x - total / 2 - 12, rowY - 22, total + 24, 44, 22);
    let cx = x - total / 2;
    for (let i = 0; i < n; i++) {
      const w = ws[i], cxm = cx + w / 2, cy = rowY;
      const c = noteColor(o.melody[i]);
      const doneNote = i < o.idx || o.state === 'done';
      const showing = o.flash === i;
      const current = o.state === 'listen' && i === o.idx;
      rectMode(CENTER);
      if (doneNote || showing) {
        fill(c[0], c[1], c[2]);
        rect(cxm, cy, showing ? w + 4 : w, showing ? 32 : 28, 14);
        fill(255);
        textAlign(CENTER, CENTER);
        textSize(11);
        text(nameOf(o.melody[i]), cxm, cy);
      } else {
        noFill();
        stroke(current ? color(c[0], c[1], c[2]) : color(190, 175, 190));
        strokeWeight(current ? 4 : 2.5);
        rect(cxm, cy, w + (current ? Math.sin(L.t * 6) * 3 : 0), 26, 13);
        if (current && o.hold > 0) {
          noStroke();
          fill(c[0], c[1], c[2], 200);
          const pw = w * Math.min(1, o.hold / needHold(i));
          rect(cxm - w / 2 + pw / 2, cy, pw, 22, 11);
        }
        noStroke();
      }
      rectMode(CORNER);
      cx += w + 8;
    }
    // 示範時頭上冒音符
    if (o.state === 'demo' && o.flash >= 0) {
      const c = noteColor(o.melody[o.flash]);
      fill(c[0], c[1], c[2]);
      textAlign(CENTER, CENTER);
      textSize(36);
      text('♪', x + 80, y - 410 - (0.8 - o.timer) * 40);
    }
  };
  return o;
}

/* ---------- 3D 風車：穩定的長音讓它越轉越快，轉夠快就替聲波橋發電 ---------- */
function Windmill(opts) {
  // opts: { x, y（地面）}；把它設成 SoundBridge 的 generator
  const o = { ...opts, speed: 0, angle: 0 };
  o.hint = '這座風車是聲波橋的發電機：用綠區的穩定長音讓它慢慢加速，轉夠快橋才會長出來。忽大忽小風車會慢下來喔！';
  o.update = (dt, L) => {
    const near = playerNear(L, o.x + 200, o.y, 520, 250);
    const lv = Voice.state.level;
    const steady = Voice.state.active && lv >= GREEN.min && lv <= GREEN.max;
    if (near && steady) o.speed = Math.min(1, o.speed + dt * 0.45);    // 約 1.2 秒轉到可以發電
    else o.speed = Math.max(0, o.speed - dt * (Voice.state.active ? 0.5 : 0.25));
    o.angle += o.speed * dt * 12 + dt * 0.3;
  };
  o.drawBack = L => {
    const ok = R3D.drawSmall(o.x, o.y - 150, 300, g => R3D.windmill(g, o.angle, Math.min(1, o.speed / 0.55)));
    if (!ok) {   // 沒有 3D 時的 2D 風車
      stroke(240, 230, 240); strokeWeight(6);
      line(o.x, o.y, o.x, o.y - 150);
      push(); translate(o.x, o.y - 150); rotate(o.angle);
      for (let k = 0; k < 4; k++) { rotate(HALF_PI); line(0, 0, 0, -70); }
      pop(); noStroke();
    }
    // 發電量
    noStroke();
    fill(255, 255, 255, 200);
    rect(o.x - 50, o.y - 30, 100, 12, 6);
    fill(o.speed > 0.55 ? color(124, 214, 170) : color(255, 209, 102));
    rect(o.x - 50, o.y - 30, 100 * o.speed, 12, 6);
    fill(80, 90, 140);
    rect(o.x - 50 + 55, o.y - 34, 2, 20);   // 發電門檻
  };
  return o;
}

/* ---------- 3D 水晶稜鏡＋光之門：唱不同的音，稜鏡轉到不同顏色的面；
             光束變成那個顏色，顏色對了門才會開 ---------- */
function PrismPuzzle(opts) {
  // opts: { x（稜鏡）, y（地面）, sourceX（光源）, gateX（門）, gateH, targetMidi, targetName }
  const pc = ((opts.targetMidi % 12) + 12) % 12;
  const o = { ...opts, rot: 0, front: 0, hold: 0, open: 0, refMidi: opts.targetMidi };
  const step = Math.PI * 2 / 12;
  const want = NOTE_COLORS[pc];
  o.hint = () => `光之門只讓「${colorName(pc)}色」的光通過。唱不同的音，水晶會轉到不同顏色的面……${colorName(pc)}色就是 ${opts.targetName}！我唱給你聽 ♪`;
  o.update = (dt, L) => {
    if (o.open > 0) { o.open = Math.min(1, o.open + dt * 0.8); o.done = true; }
    const near = playerNear(L, o.x, o.y, 600, 260);
    // 唱的音決定水晶要轉到哪一面（忽略八度，唱名 0～11 剛好轉一圈）
    if (near && Voice.state.active && Voice.state.midi != null) {
      const p = ((Voice.state.midi % 12) + 12) % 12;
      const target = -(p + 0.5) * step + step / 2;
      let d = Math.atan2(Math.sin(target - o.rot), Math.cos(target - o.rot));   // 走最短的方向
      o.rot += d * Math.min(1, dt * 6);
    }
    // 現在朝向玩家的是哪一面
    o.front = ((Math.round(-o.rot / step) % 12) + 12) % 12;
    if (o.open > 0 || !near) return;
    if (Voice.isOnTarget(opts.targetMidi, 0.5) && o.front === pc) o.hold += dt;
    else o.hold = Math.max(0, o.hold - dt);
    if (Voice.state.active) {
      L.setMsg(o.front === pc ? `${colorName(pc)}光！保持住～` : `現在是${colorName(o.front)}光（${Voice.NOTE_NAMES[o.front]}），門要${colorName(pc)}光`, 4);
    } else {
      L.setMsg(`唱歌轉動水晶，讓光變成${colorName(pc)}色`, 3);
    }
    if (o.hold >= 1.2) {
      o.open = 0.01;
      Assets.correct.play();
      Game.burst(opts.gateX, o.y - opts.gateH / 2, want, 60);
      Game.spiritSay(`光門打開了！記住：${colorName(pc)}色的光就是 ${opts.targetName}。`);
    }
  };
  o.solid = () => o.open >= 1 ? null : { x: opts.gateX - 30, y: o.y - opts.gateH * (1 - o.open), w: 60, h: opts.gateH * (1 - o.open) };
  o.drawBack = L => {
    const beamY = o.y - 120;
    const c = NOTE_COLORS[o.front];
    // 光源 → 稜鏡：白光
    noStroke();
    fill(255, 255, 255, 140);
    rect(opts.sourceX, beamY - 6, o.x - opts.sourceX, 12, 6);
    // 稜鏡 → 門：變成朝前那一面的顏色
    const hitGate = o.open < 1;
    const endX = hitGate ? opts.gateX - 30 : opts.gateX + 400;
    fill(c[0], c[1], c[2], 190 + Math.sin(L.t * 8) * 40);
    rect(o.x, beamY - 9, endX - o.x, 18, 9);
    fill(255, 255, 255, 150);
    rect(o.x, beamY - 3, endX - o.x, 6, 3);
    // 光源燈柱
    fill(200, 170, 160);
    rect(opts.sourceX - 14, beamY, 28, o.y - beamY);
    fill(255, 250, 220);
    circle(opts.sourceX, beamY, 40);
  };
  o.draw = L => {
    // 稜鏡底座＋3D 水晶
    noStroke();
    fill(214, 170, 160);
    rect(o.x - 60, o.y - 30, 120, 30, 8);
    const ok = R3D.drawSmall(o.x, o.y - 120, 210, g => R3D.prism(g, o.rot - step / 2, Math.sin(L.t * 3)));
    if (!ok) {
      const c = NOTE_COLORS[o.front];
      fill(c[0], c[1], c[2]);
      quad(o.x, o.y - 200, o.x + 50, o.y - 120, o.x, o.y - 40, o.x - 50, o.y - 120);
    }
    // 顏色↔唱名對照（小圓點）
    for (let i = 0; i < 12; i++) {
      if ([1, 3, 6, 8, 10].includes(i)) continue;
      const k = [0, 2, 4, 5, 7, 9, 11].indexOf(i);
      const cx = o.x - 105 + k * 35, cy = o.y + 30;
      const cc = NOTE_COLORS[i];
      fill(cc[0], cc[1], cc[2]);
      circle(cx, cy, i === o.front ? 30 : 22);
      fill(255);
      textAlign(CENTER, CENTER);
      textSize(9);
      text(Voice.NOTE_NAMES[i], cx, cy);
    }
    // 光之門
    const h = opts.gateH * (1 - o.open);
    fill(want[0], want[1], want[2], 120);
    rect(opts.gateX - 50, o.y - opts.gateH - 30, 100, 30, 12, 12, 0, 0);
    fill(want[0], want[1], want[2], 200);
    rect(opts.gateX - 30, o.y - h, 60, h, 6);
    if (h > 60) {
      fill(255);
      textAlign(CENTER, CENTER);
      textSize(20);
      text(opts.targetName, opts.gateX, o.y - h / 2);
      // 進度
      fill(255, 255, 255, 200);
      rect(opts.gateX - 26, o.y - h + 10, 52 * Math.min(1, o.hold / 1.2), 6, 3);
    }
  };
  return o;
}

// 唱名顏色的中文名字（給提示用）
function colorName(pc) {
  return ['紅', '紅橘', '橘', '橘黃', '黃', '黃綠', '綠', '青', '天藍', '藍', '藍紫', '紫'][pc];
}

/* ---------- 氣氛：漂浮的光點＋畫面四周淡淡的暗角 ---------- */
function drawAmbience(L, col = [255, 255, 255]) {
  noStroke();
  for (let i = 0; i < 26; i++) {
    const x = ((i * 173 + L.t * (12 + (i % 5) * 6)) % (VW + 100)) - 50;
    const y = ((i * 97 - L.t * (8 + (i % 3) * 5)) % (VH + 100) + VH + 100) % (VH + 100) - 50;
    const a = 90 + 80 * Math.sin(L.t * 2 + i);
    fill(col[0], col[1], col[2], a);
    circle(x, y, 3 + (i % 4));
  }
  // 暗角：四周一圈半透明
  for (let k = 0; k < 6; k++) {
    noFill();
    stroke(120, 80, 140, 10);
    strokeWeight(60);
    rect(-30 + k * 6, -30 + k * 6, VW + 60 - k * 12, VH + 60 - k * 12, 80);
  }
  noStroke();
}

/* =========================================================
   開嗓機關（照真正的開嗓順序：吐氣 → 哼鳴 → 滑音 → 斷音）
   ========================================================= */

/* ---------- 濃霧：用「嘶～」的氣音吹散（練吐氣） ---------- */
function FogWall(opts) {
  // opts: { x, y（地面）, h }
  const o = { ...opts, density: 1 };
  o.hint = '開嗓第一步是吐氣：牙齒輕輕咬住，發出長長的「嘶～」，不要出聲唱。氣要細、要穩，濃霧就會被吹散。（鍵盤模式按住 H）';
  o.update = (dt, L) => {
    if (o.density <= 0) { o.done = true; return; }
    const near = Math.abs(L.player.x - o.x) < 360 && Math.abs(L.player.y - o.y) < 250;
    if (!near) return;
    if (Voice.state.breathy) {
      o.density = Math.max(0, o.density - dt / 3);      // 吹 3 秒就散
      if (Math.random() < 0.4) Game.particles.push({ x: o.x + random(-40, 40), y: o.y - random(40, o.h), vx: random(80, 220), vy: random(-60, 60), life: 1, col: [255, 255, 255] });
      L.setMsg(`吹散它！${Math.round((1 - o.density) * 100)}%`, 4);
    } else if (Voice.state.active) {
      L.setMsg('要用「嘶～」的氣音，不要出聲唱喔', 4);
    } else {
      L.setMsg('濃霧擋住了！用長長的「嘶～」把它吹散', 3);
    }
    if (o.density <= 0) {
      Assets.correct.play();
      Game.spiritSay('霧散了！吐氣練習完成，接下來輕輕地「哼」～');
    }
  };
  o.solid = () => o.density > 0.15 ? { x: o.x - 40, y: o.y - o.h, w: 80, h: o.h } : null;
  o.drawFront = L => {
    if (o.density <= 0) return;
    noStroke();
    for (let i = 0; i < 14; i++) {
      const yy = o.y - (i / 14) * o.h - 10;
      const xx = o.x + Math.sin(L.t * 0.8 + i * 1.7) * 30;
      fill(255, 255, 255, 150 * o.density);
      ellipse(xx, yy, 170 * (0.6 + o.density * 0.4), 70);
    }
  };
  return o;
}

/* ---------- 睡著的巨獸：輕輕哼歌（mp 以下）牠會飄起來讓路；太大聲會醒來 ---------- */
function SleepingBeast(opts) {
  // opts: { x, y（地面）}
  const SOFT = 0.56;                      // 音量條 mf 以下才算「輕輕的」
  const o = { ...opts, progress: 0, awake: 0, zz: 0 };
  o.hint = '開嗓第二步是哼鳴：閉上嘴巴「嗯～」，或是嘴唇放鬆「噗嚕嚕～」。要有音高、但要輕輕的（音量條 mp 附近，不要超過 mf），巨獸聽到搖籃曲就會在夢裡飄起來。';
  o.update = (dt, L) => {
    o.zz += dt;
    if (o.progress >= 1) { o.done = true; return; }
    const near = Math.abs(L.player.x - o.x) < 420 && Math.abs(L.player.y - o.y) < 250;
    if (!near) return;
    const lv = Voice.state.level;
    const humming = Voice.state.active && Voice.state.midi != null && lv <= SOFT;
    if (humming) {
      o.progress = Math.min(1, o.progress + dt / 3.5);
      o.awake = Math.max(0, o.awake - dt * 2);
      L.setMsg(`好好聽的搖籃曲～ ${Math.round(o.progress * 100)}%`, 4);
    } else if (Voice.state.active && lv > SOFT) {
      o.awake = Math.min(1, o.awake + dt * 3);
      o.progress = Math.max(0, o.progress - dt * 0.4);
      L.setMsg('太大聲了，牠快醒了！輕輕地哼～（不要超過 mf）', 5);
    } else if (Voice.state.active) {
      L.setMsg('要「哼」出音高喔：閉著嘴「嗯～」', 4);
    } else {
      o.awake = Math.max(0, o.awake - dt);
      L.setMsg('巨獸睡著擋住路了……輕輕哼一首搖籃曲吧', 3);
    }
    if (o.progress >= 1) {
      Assets.correct.play();
      Game.spiritSay('牠在夢裡飄走了！哼鳴可以讓聲音有共鳴，又不傷喉嚨。');
    }
  };
  // 飄起來之後碰撞框跟著往上，路就空出來了
  o.solid = () => {
    const lift = o.progress * 260;
    return { x: o.x - 120, y: o.y - 150 - lift, w: 240, h: 150 };
  };
  o.draw = L => {
    const lift = o.progress * 260;
    const bob = Math.sin(L.t * 1.5) * 4;
    const x = o.x, y = o.y - lift + bob;
    noStroke();
    fill(0, 0, 0, 30 * (1 - o.progress));
    ellipse(x, o.y, 250, 26);
    // 身體（圓滾滾）
    fill(170, 150, 210);
    ellipse(x, y - 70, 250, 150);
    fill(200, 185, 235);
    ellipse(x + 20, y - 50, 150, 80);
    // 耳朵
    fill(150, 130, 195);
    triangle(x - 80, y - 125, x - 60, y - 175, x - 35, y - 135);
    triangle(x - 20, y - 140, x + 5, y - 185, x + 20, y - 140);
    // 眼睛：睡著是一條線，快醒時張開
    stroke(70, 60, 90);
    strokeWeight(4);
    if (o.awake < 0.5) { line(x - 70, y - 90, x - 50, y - 90); line(x - 20, y - 92, x, y - 92); }
    noStroke();
    if (o.awake >= 0.5) { fill(70, 60, 90); circle(x - 60, y - 90, 14); circle(x - 10, y - 92, 14); }
    // Z z z
    if (o.awake < 0.5) {
      fill(110, 100, 150, 200);
      textAlign(CENTER, CENTER);
      for (let i = 0; i < 3; i++) {
        const k = (o.zz * 0.6 + i / 3) % 1;
        textSize(18 + i * 8);
        text('z', x + 90 + k * 40, y - 150 - k * 70);
      }
    }
    // 夢泡泡
    if (o.progress > 0) {
      fill(255, 255, 255, 120);
      circle(x + 120, y - 160, 30 * o.progress);
      circle(x + 150, y - 200, 50 * o.progress);
    }
  };
  return o;
}

/* ---------- 滑音藤蔓：從低音「嗚～↗」連續滑到高音，藤蔓頂端的花台就升起來（練滑音） ---------- */
function SirenVine(opts) {
  // opts: { x, baseY, topY, w, range（要滑幾個半音才到頂，預設 7）}
  const range = opts.range || 7;
  const o = { ...opts, grow: 0, y: opts.baseY, py: opts.baseY, dy: 0, start: null, peak: null, last: null, quiet: 0 };
  o.hint = `開嗓第三步是滑音：像警笛一樣「嗚～↗」，從你最舒服的低音，連續滑到高音（至少 ${range} 個半音，大約 Do 滑到 Sol）。中間不要斷，花台就會一路升上去！`;
  o.refMidi = null;
  o.update = (dt, L) => {
    const near = playerNear(L, o.x, (o.baseY + o.topY) / 2, 380, 420);
    const m = Voice.state.midi;
    if (near && Voice.state.active && m != null) {
      o.quiet = 0;
      if (o.start === null) { o.start = m; o.peak = m; o.last = m; }
      if (Math.abs(m - o.last) < 3) {                 // 一下跳太多的當作雜訊（偵測錯八度）
        o.peak = Math.max(o.peak, m);
        o.last = m;
      }
      const g = constrain((o.peak - o.start) / range, 0, 1);
      o.grow = Math.max(o.grow, g);
      if (o.grow < 1) L.setMsg(`往上滑「嗚～↗」！已經滑了 ${Math.max(0, o.peak - o.start).toFixed(1)} / ${range} 個半音`, 4);
      else L.setMsg('到頂了！走到旁邊的高台上', 4);
    } else {
      o.quiet += dt;
      if (o.quiet > 0.35) { o.start = null; o.peak = null; }   // 斷掉了，下一次重新從低音開始
      // 沒唱的時候慢慢降回去（到頂之後降得比較慢，給你時間走過去）
      if (o.quiet > 0.5) o.grow = Math.max(0, o.grow - dt * (o.grow >= 1 ? 0.06 : 0.25));
      if (near) {
        if (o.grow >= 1) L.setMsg('到頂了！走到旁邊的高台上', 3);
        else if (L.player.standOn === o) L.setMsg('從你最低的舒服音，連續滑到高音「嗚～↗」，中間不要停！', 3);
        else L.setMsg('站上藤蔓的花台，用滑音「嗚～↗」讓它長高', 3);
      }
    }
    // 第一次走近：音符精靈主動說明
    if (near && !o.met && !L.frozen) {
      o.met = true;
      Game.spiritSay('這是滑音藤蔓！站上花台，像警笛一樣「嗚～↗」從低音滑到高音，藤蔓就會長高。');
    }
    o.py = o.y;
    const target = o.baseY - (o.baseY - o.topY) * o.grow;
    o.y += (target - o.y) * Math.min(1, dt * 6);
    o.dy = o.y - o.py;
  };
  o.solid = () => ({ x: o.x - o.w / 2, y: o.y, w: o.w, h: 22, py: o.py, owner: o });
  o.drawBack = L => {
    // 藤蔓：從地面彎彎曲曲長到花台
    noFill();
    stroke(110, 180, 120);
    strokeWeight(10);
    beginShape();
    for (let yy = o.baseY + 30; yy >= o.y; yy -= 12) curveVertex(o.x + Math.sin(yy * 0.03 + L.t) * 14, yy);
    curveVertex(o.x, o.y);
    endShape();
    noStroke();
    // 葉子
    fill(140, 205, 140);
    for (let yy = o.baseY; yy > o.y + 20; yy -= 46) {
      const side = (Math.floor(yy / 46) % 2) ? 1 : -1;
      ellipse(o.x + side * 22 + Math.sin(yy * 0.03 + L.t) * 14, yy, 34, 16);
    }
    // 旁邊的滑音刻度（音高越高，越上面）
    for (let i = 0; i <= range; i++) {
      const yy = o.baseY - (o.baseY - o.topY) * (i / range);
      fill(255, 255, 255, i / range <= o.grow ? 230 : 90);
      circle(o.x - o.w / 2 - 24, yy, 10);
    }
  };
  o.draw = L => {
    // 花台
    noStroke();
    fill(255, 160, 190);
    for (let k = 0; k < 6; k++) {
      const a = k / 6 * TWO_PI + L.t * 0.4;
      ellipse(o.x + Math.cos(a) * o.w * 0.32, o.y + 8 + Math.sin(a) * 8, o.w * 0.5, 22);
    }
    fill(255, 220, 120);
    rect(o.x - o.w / 2, o.y, o.w, 16, 8);
  };
  return o;
}

/* ---------- 「哈！」跳躍區：這一段只能用聲音跳，每喊一聲「哈！」跳一下（練斷音） ---------- */
function HaZone(opts) {
  // opts: { x1, x2, y }（y 給提示用）
  const o = { ...opts, haZone: true, x: (opts.x1 + opts.x2) / 2 };
  o.hint = '開嗓第四步是斷音：用肚子的力量，短短地喊「哈！哈！哈！」。每喊一聲，艾莉亞就跳一下。一邊往前走，一邊在石頭邊緣喊！';
  o.update = (dt, L) => {
    if (L.player.x > o.x1 && L.player.x < o.x2) L.setMsg('喊「哈！」就會跳（這裡只能用聲音跳）', 2);
  };
  o.drawBack = L => {
    noStroke();
    fill(255, 150, 90, 160);
    textAlign(CENTER, CENTER);
    textStyle(BOLD);
    textSize(30);
    text('哈！', o.x1 + 40, o.y - 200 + Math.sin(L.t * 6) * 6);
    textStyle(NORMAL);
  };
  return o;
}
