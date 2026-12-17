/* =========================================================
   game.js　遊戲核心：素材、場景切換、星光能量、進度、對話框、共用繪圖
   ---------------------------------------------------------
   畫面用「虛擬解析度」1280×720 設計，會自動縮放到任何螢幕（手機建議橫放）。
   每個場景（關卡）是一個物件，用 Game.register('名字', {...}) 註冊：
     enter(params)  進入場景時
     update(dt)     每一格更新（dt = 經過幾秒）
     draw()         每一格畫面（座標是 1280×720）
     pressed(x, y)  點擊畫面（座標已換算成 1280×720）
     exit()         離開場景時
   ========================================================= */

const VW = 1280, VH = 720;          // 虛擬解析度
const GAME_TITLE = 'Sound of Skies（聲之浮島）';   // 遊戲名稱（想換名字改這裡）
// SOS：有些人唱歌聽起來像在喊「救命啊」——這款遊戲就是來回應你的求救訊號，幫你把音唱準

// 三座島的資料：名字、題庫範圍（questions.csv 的第幾題，從 0 開始）、場景名稱
const ISLANDS = [
  { name: '氣息峽谷', scene: 'level1', qFrom: 0, qTo: 3,  color: [124, 214, 170], learn: '氣息穩定與強弱控制' },
  { name: '音階神殿', scene: 'level2', qFrom: 4, qTo: 7,  color: [255, 209, 102], learn: '音高與即時修正' },
  { name: '迴聲高塔', scene: 'level3', qFrom: 8, qTo: 11, color: [255, 138, 128], learn: '音程與旋律模仿' }
];

/* ---------- 1. 素材（在 preload 裡載入） ---------- */

const Assets = {};
function loadGameAssets() {
  const base = 'assets/範例素材/';
  Assets.guard    = loadImage(base + 'images/guard.png');       // 關主（老師的範例素材）4 格
  // 艾莉亞、萊昂（星火奧德賽的原創角色，Gemini 生成；每張是橫向影格條，腳底對齊格子底部）
  for (const [set, def] of Object.entries(SPRITE_SETS)) {
    for (const anim of Object.keys(def.frames)) {
      def.img = def.img || {};
      def.img[anim] = loadImage(`assets/characters/${set}/${anim}.png`);
    }
  }
  // 機關的美術（Gemini 繪製；去背、裁切好放在 assets/props/）
  Assets.logo = loadImage('assets/ui/logo.png');      // Gemini 設計的 logo
  Assets.props = {};
  for (const name of Object.keys(PROPS)) Assets.props[name] = loadImage(`assets/props/${name}.png`);
  Assets.correct  = loadSound(base + 'sounds/correct.wav');
  Assets.wrong    = loadSound(base + 'sounds/wrong.wav');
  Assets.table    = loadTable('data/questions.csv', 'csv', 'header');
}

// 每張道具圖：ow = 原圖寬度（同一組狀態用同一個比例畫，換圖時大小才不會跳），cx = 底部中心在圖的幾 %
const PROPS = {
  boulder_0: { ow: 294, cx: 0.51 }, boulder_1: { ow: 398, cx: 0.481 }, boulder_2: { ow: 375, cx: 0.536 },
  statue_idle: { ow: 254, cx: 0.506 }, statue_sing: { ow: 290, cx: 0.493 },
  portal: { ow: 590, cx: 0.503 },
  flower_0: { ow: 296, cx: 0.476 }, flower_1: { ow: 310, cx: 0.487 },
  lamp_a: { ow: 150, cx: 0.503 }
};
// 畫道具：x = 底部中心，bottom = 底部的 y，k = 原圖 1 px 要畫成幾 px
function drawProp(name, x, bottom, k) {
  const img = Assets.props[name], P = PROPS[name];
  if (!img || !img.width) return 0;
  const w = P.ow * k, h = w * img.height / img.width;
  image(img, x - w * P.cx, bottom - h, w, h);
  return h;
}

/* ---------- 2. 遊戲狀態與場景管理 ---------- */

const Game = {
  scenes: {},
  scene: null,
  sceneName: '',
  energy: 5,
  maxEnergy: 5,
  progress: { unlocked: 1, stars: [0, 0, 0] },   // 解鎖到第幾座島、每座島的星等
  view: { s: 1, ox: 0, oy: 0 },                    // 縮放比例與位移（虛擬座標 → 螢幕）
  questions: [],
  particles: [],
  busy: false                                      // 換場景中
};

Game.register = function (name, scene) {
  this.scenes[name] = scene;
};

// 換場景：黑幕淡出 → 換 → 淡入
Game.go = function (name, params = {}) {
  if (this.busy) return;
  this.busy = true;
  const fade = document.getElementById('fade');
  fade.classList.add('on');
  setTimeout(() => {
    if (this.scene && this.scene.exit) this.scene.exit();
    closeAllOverlays();
    this.particles = [];
    this.scene = this.scenes[name];
    this.sceneName = name;
    // 需要發聲的場景，鍵盤模式才顯示觸控按鈕
    document.body.classList.toggle('voice-scene', !!this.scene.usesVoice);
    document.body.classList.toggle('move-scene', !!this.scene.usesMove);
    if (this.scene.enter) this.scene.enter(params);
    fade.classList.remove('on');
    this.busy = false;
  }, 400);
};

// 把題庫讀成陣列：{ q, opts[4], ans(0~3), hint }
Game.loadQuestions = function () {
  this.questions = Assets.table.getRows().map(r => ({
    q: r.getString(0),
    opts: [r.getString(1), r.getString(2), r.getString(3), r.getString(4)],
    ans: 'ABCD'.indexOf(r.getString(5).trim().toUpperCase()),
    hint: r.getString(6)
  }));
};

// 從某座島的 4 題裡隨機抽 2 題（剩下的當備用）
Game.pickQuestions = function (islandIndex) {
  const isl = ISLANDS[islandIndex];
  const pool = this.questions.slice(isl.qFrom, isl.qTo + 1);
  return shuffle(pool).slice(0, 2);
};

/* ---------- 3. 進度存檔（記錄解鎖和星等） ---------- */

Game.loadProgress = function () {
  try {
    const p = JSON.parse(localStorage.getItem('islandProgress') || 'null');
    if (p && p.stars) this.progress = p;
  } catch (e) { }
  // 已經破過第 3 關：主角是覺醒版艾莉亞
  if (this.progress.stars[2] > 0) this.heroSet = 'aria_big';
};
Game.saveProgress = function () {
  try { localStorage.setItem('islandProgress', JSON.stringify(this.progress)); } catch (e) { }
};
Game.resetProgress = function () {
  this.progress = { unlocked: 1, stars: [0, 0, 0] };
  this.saveProgress();
};
// 通關：記錄星等（只保留最好的）、解鎖下一座島
Game.clearIsland = function (i, stars) {
  this.progress.stars[i] = Math.max(this.progress.stars[i], stars);
  this.progress.unlocked = Math.max(this.progress.unlocked, i + 2);
  this.saveProgress();
};
// 星等：這座島答錯 0 題 = 3 星，1 題 = 2 星，2 題以上 = 1 星
Game.starsFor = wrong => wrong === 0 ? 3 : wrong === 1 ? 2 : 1;

/* ---------- 4. 星光能量（只有答錯會扣） ---------- */

Game.resetEnergy = function () {
  this.energy = this.maxEnergy;
  this.updateHud();
};
// 扣 1 顆；用完回傳 true（呼叫的地方要停下來），1.5 秒後進入失敗結局
Game.loseEnergy = function () {
  this.energy = Math.max(0, this.energy - 1);
  this.updateHud(true);
  if (this.energy === 0) {
    const from = this.sceneName;
    setTimeout(() => this.go('fail', { from }), 1500);
    return true;
  }
  return false;
};

/* ---------- 5. HUD（左上角：關卡名稱＋星光能量） ---------- */

Game.hud = function (show, title = '') {
  document.getElementById('hud').classList.toggle('hidden', !show);
  document.getElementById('hudTitle').textContent = title;
  document.getElementById('btnHome').classList.toggle('hidden', !show);
  this.updateHud();
};
Game.updateHud = function (lost = false) {
  const el = document.getElementById('hudEnergy');
  let html = '';
  for (let i = 0; i < this.maxEnergy; i++) {
    const cls = i < this.energy ? 'star' : 'star empty';
    const anim = lost && i === this.energy ? ' lost' : '';
    html += `<span class="${cls}${anim}">★</span>`;
  }
  el.innerHTML = html;
};

/* ---------- 6. 對話框（劇本台詞） ---------- */

// lines：[{ who: '音符精靈', text: '…' }, …]；全部看完呼叫 onDone
// 字一個一個跑出來（每秒約 35 字），跑的時候有角色的「嗶嗶聲」（dialogvoice.js）
// 字還在跑時按「繼續」→ 先一次顯示整句；再按一次才換下一句
Game.dialog = function (lines, onDone) {
  const box = document.getElementById('dialog');
  const textEl = document.getElementById('dialogText');
  let i = 0, shown = 0, timer = null;
  const lineId = Math.random();
  const typing = () => shown < lines[i].text.length;
  const show = () => {
    document.getElementById('dialogWho').textContent = lines[i].who || '';
    shown = 0;
    textEl.textContent = '';
    box.classList.remove('hidden');
    clearInterval(timer);
    timer = setInterval(() => {
      const L = lines[i];
      shown = Math.min(L.text.length, shown + 1);
      textEl.textContent = L.text.slice(0, shown);
      DialogVoice.tick(L.who, lineId + i, shown, L.text);
      if (!typing()) clearInterval(timer);
    }, 28);
  };
  const next = () => {
    if (typing()) {                         // 先把這句顯示完
      clearInterval(timer);
      shown = lines[i].text.length;
      textEl.textContent = lines[i].text;
      return;
    }
    i++;
    if (i < lines.length) show();
    else {
      box.classList.add('hidden');
      Game.dialogNext = null;
      onDone && onDone();
    }
  };
  Game.dialogNext = next;
  show();
};

/* ---------- 7. 音符精靈（提示角色） ---------- */

// 精靈說話：在畫面上方顯示泡泡；midi 有給的話順便播參考音
Game.spiritSay = function (text, midi = null) {
  const b = document.getElementById('spiritBubble');
  b.textContent = '🧚 ' + text;
  b.classList.add('show');
  DialogVoice.chirp();
  clearTimeout(this._spiritTimer);
  this._spiritTimer = setTimeout(() => b.classList.remove('show'), 6000);
  if (midi !== null) Voice.playReference(midi, 1);
};
// 場景可以設定「現在按精靈會說什麼」
Game.spiritHint = null;
Game.spiritButton = function (show) {
  document.getElementById('btnSpirit').classList.toggle('hidden', !show);
};

/* ---------- 8. 通關面板 ---------- */

Game.showClear = function (islandIndex, wrong, onClose) {
  const stars = this.starsFor(wrong);
  this.clearIsland(islandIndex, stars);
  Assets.correct.play();
  document.getElementById('clearTitle').textContent = `🎉 ${ISLANDS[islandIndex].name} 通關！`;
  document.getElementById('clearStars').innerHTML =
    '★'.repeat(stars).split('').map(s => '<span class="star">★</span>').join('') +
    '<span class="star empty">★</span>'.repeat(3 - stars);
  document.getElementById('clearText').textContent =
    `學到了：${ISLANDS[islandIndex].learn}。答錯 ${wrong} 題，星光能量還有 ${this.energy} 顆。`;
  document.getElementById('clearPanel').classList.remove('hidden');
  document.getElementById('btnClearOk').onclick = () => {
    document.getElementById('clearPanel').classList.add('hidden');
    onClose ? onClose() : this.go('select');
  };
};

// 開嗓草原完成（沒有星等，只記錄「暖身過了」）
Game.showWarmupClear = function () {
  this.progress.warm = true;
  this.saveProgress();
  Assets.correct.play();
  document.getElementById('clearTitle').textContent = '🌱 開嗓完成！';
  document.getElementById('clearStars').innerHTML = '🎵';
  document.getElementById('clearText').textContent =
    '吐氣、哼鳴、滑音、斷音都做過了，喉嚨暖好了！接下來去點亮三座浮島吧。每次唱歌前，都可以回來這裡暖身。';
  document.getElementById('clearPanel').classList.remove('hidden');
  document.getElementById('btnClearOk').onclick = () => {
    document.getElementById('clearPanel').classList.add('hidden');
    this.go('select');
  };
};

// 換場景時把所有浮動視窗關掉
function closeAllOverlays() {
  for (const id of ['dialog', 'quiz', 'clearPanel']) document.getElementById(id).classList.add('hidden');
  document.getElementById('spiritBubble').classList.remove('show');
  Game.dialogNext = null;
  Game.spiritHint = null;
}

/* ---------- 9. 共用繪圖：主角、關主、音符精靈、粒子、按鈕 ---------- */

const HERO_W = 120, HERO_H = 150;   // 主角在畫面上的大小（站著時頭頂到腳底 150）

// 角色精靈圖：每個動作有幾格、每秒播幾格
const SPRITE_SETS = {
  aria_small: { name: '艾莉亞', frames: { stand: 8, walk: 9, jump: 7, falling: 3 }, fps: { stand: 8, walk: 14, jump: 14, falling: 10 } },
  aria_big:   { name: '艾莉亞（覺醒）', frames: { stand: 8, walk: 8 }, fps: { stand: 8, walk: 12 } },
  leon:       { name: '萊昂', frames: { stand: 8 }, fps: { stand: 8 } },
  mami:       { name: '巴麻美', frames: { stand: 7 }, fps: { stand: 8 } },
  reimu:      { name: '博麗靈夢', frames: { stand: 5 }, fps: { stand: 6 } }
};
Game.heroSet = 'aria_small';    // 目前的主角造型（結局會換成覺醒版）

// 畫角色精靈：x 是腳底中心，feet 是腳底高度；height = 站著時的顯示高度
// anim 沒有的話用 stand；progress（0～1）有給的話，用它決定格數（跳躍用）
function drawSpriteSet(set, anim, x, feet, facing = 1, tilt = 0, height = HERO_H, progress = null) {
  const def = SPRITE_SETS[set];
  if (!def.frames[anim]) anim = 'stand';
  const img = def.img[anim], n = def.frames[anim];
  if (!img || !img.width) return;
  const fw = img.width / n, fh = img.height;
  const k = height / def.img.stand.height;          // 全部動作用同一個縮放，切換時不會忽大忽小
  const f = progress !== null ? Math.min(n - 1, Math.floor(progress * n)) : Math.floor(millis() / 1000 * def.fps[anim]) % n;
  push();
  translate(x, feet);
  rotate(tilt);
  scale(facing, 1);
  image(img, -fw * k / 2, -fh * k, fw * k, fh * k, f * fw, 0, fw, fh);
  pop();
}

// 畫主角：mode = 'walk' / 'stop' / 'jump' / 'fall'
function drawHero(x, feet, mode = 'stop', facing = 1, tilt = 0, progress = null) {
  const anim = { walk: 'walk', stop: 'stand', jump: 'jump', fall: 'falling' }[mode] || 'stand';
  drawSpriteSet(Game.heroSet, anim, x, feet, facing, tilt * 0.5, HERO_H, progress);
}

// 畫關主（老師範例素材的貓頭鷹；目前各關都改用角色圖，留著備用）
function drawGuard(x, feet, alpha = 255) {
  const f = Math.floor(millis() / 300) % 4;
  push();
  tint(255, alpha);
  image(Assets.guard, x - HERO_W / 2, feet - HERO_H, HERO_W, HERO_H, f * 160, 0, 160, 200);
  pop();
}

// 畫音符精靈：發光的金色八分音符，會上下飄
function drawSpirit(x, y) {
  const bob = Math.sin(millis() / 400) * 8;
  push();
  translate(x, y + bob);
  noStroke();
  fill(255, 236, 150, 70);
  circle(0, 0, 70);                       // 光暈
  fill(255, 206, 84);
  ellipse(-4, 10, 30, 24);                // 音符的頭
  rect(8, -26, 5, 38, 2);                 // 符桿
  beginShape();                           // 符尾
  vertex(13, -26); bezierVertex(30, -18, 30, -4, 20, 4); bezierVertex(24, -6, 20, -14, 13, -14);
  endShape(CLOSE);
  fill(80, 70, 60);
  circle(-9, 8, 4);                       // 眼睛
  circle(1, 8, 4);
  noFill();
  stroke(80, 70, 60);
  strokeWeight(1.5);
  arc(-4, 13, 8, 5, 0, PI);               // 微笑
  pop();
}

// 粒子特效（座標是 1280×720）
Game.burst = function (x, y, col, n = 40) {
  for (let i = 0; i < n; i++) {
    const a = random(TWO_PI), s = random(80, 280);
    this.particles.push({ x, y, vx: cos(a) * s, vy: sin(a) * s - 80, life: 1, col });
  }
};
Game.drawParticles = function (dt) {
  noStroke();
  for (let i = this.particles.length - 1; i >= 0; i--) {
    const p = this.particles[i];
    p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 200 * dt; p.life -= dt * 0.8;
    if (p.life <= 0) { this.particles.splice(i, 1); continue; }
    fill(p.col[0], p.col[1], p.col[2], p.life * 255);
    circle(p.x, p.y, 10 * p.life + 2);
  }
};

// 在畫布上畫一個圓角按鈕，回傳範圍（給 pressed 判斷用）
function drawButton(label, x, y, w, h, primary = false) {
  noStroke();
  fill(80, 90, 140, 40);
  rect(x + 2, y + 4, w, h, 14);
  fill(primary ? color(124, 140, 240) : color(255));
  rect(x, y, w, h, 14);
  fill(primary ? 255 : color(80, 90, 140));
  textAlign(CENTER, CENTER);
  textSize(h * 0.42);
  text(label, x + w / 2, y + h / 2);
  return { x, y, w, h };
}
const inRect = (px, py, r) => r && px > r.x && px < r.x + r.w && py > r.y && py < r.y + r.h;

// 柔和的直向漸層（畫比畫面大的範圍，手機上下左右的黑邊也一起蓋掉）
function gradientBg(c1, c2) {
  noStroke();
  for (let y = -400; y < VH + 400; y += 8) {
    const t = constrain((y + 0) / VH, 0, 1);
    fill(lerpColor(color(...c1), color(...c2), t));
    rect(-1500, y, VW + 3000, 9);
  }
}

// 遠處的雲（給背景用）
function drawClouds(offset, alpha = 200) {
  noStroke();
  fill(255, 255, 255, alpha);
  for (let i = 0; i < 8; i++) {
    const x = ((i * 380 - offset * 0.2) % 3040 + 3040) % 3040 - 400;
    const y = 90 + (i % 3) * 55;
    ellipse(x, y, 160, 46);
    ellipse(x + 50, y - 16, 110, 50);
    ellipse(x - 50, y - 8, 90, 36);
  }
}

// 音量條（關卡右邊）：綠區、噪音門檻、目前音量
function drawVolumeMeter(x, y, h, greenMin, greenMax) {
  const lv = Voice.state.level;
  noStroke();
  fill(255, 255, 255, 190);
  rect(x, y, 34, h, 10);
  fill(124, 214, 170, 140);
  rect(x, y + h * (1 - greenMax), 34, h * (greenMax - greenMin));
  const inGreen = Voice.state.active && lv >= greenMin && lv <= greenMax;
  fill(inGreen ? color(60, 180, 130) : color(130, 160, 230));
  rect(x + 6, y + h * (1 - lv), 22, h * lv, 6);
  // 大聲區（f 以上，震碎巨石用）
  fill(255, 150, 120, 70);
  rect(x, y, 34, h * (1 - 0.8), 10, 10, 0, 0);
  // 強弱記號：pp 很弱 → ff 很強
  fill(80, 90, 140);
  textAlign(RIGHT, CENTER);
  textStyle(BOLDITALIC);
  textSize(14);
  for (const [mark, v] of [['pp', 0.1], ['p', 0.25], ['mp', 0.4], ['mf', 0.55], ['f', 0.75], ['ff', 0.92]]) {
    text(mark, x - 6, y + h * (1 - v));
  }
  textStyle(NORMAL);
  textAlign(CENTER, TOP);
  textSize(15);
  text('音量', x + 17, y + h + 6);
}

// 畫面下方的引導文字（溫柔提示）
function drawGuide(msg) {
  if (!msg) return;
  textSize(26);
  const w = textWidth(msg) + 50;
  noStroke();
  fill(255, 255, 255, 220);
  rect(VW / 2 - w / 2, 610, w, 52, 26);
  fill(80, 90, 140);
  textAlign(CENTER, CENTER);
  text(msg, VW / 2, 636);
}
