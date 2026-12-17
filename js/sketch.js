/* =========================================================
   sketch.js　p5.js 主程式：載入素材、每一格更新目前的場景
   ---------------------------------------------------------
   場景都寫在其他檔案（scenes.js、level1.js、level2.js、practice.js），
   這裡只負責：縮放畫面、把點擊轉給場景、每一格更新聲音。
   ========================================================= */

function preload() {
  loadGameAssets();          // game.js：圖片精靈、音效、題庫
}

function setup() {
  const c = createCanvas(windowWidth, windowHeight);
  c.parent('stage');
  textFont('sans-serif');
  Game.loadQuestions();
  Game.loadProgress();
  computeView();
  Game.scene = Game.scenes.title;            // 先停在標題畫面（還沒按開始前不會動）
  Game.sceneName = 'title';
  UI.init(() => { Music.begin(); Game.go('title'); });   // 按「開始」開好麥克風後，進入標題（也開始放音樂）
  initGameButtons();
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  computeView();
}

// 算出 1280×720 要縮放多少、放在畫面中間
function computeView() {
  const s = Math.min(width / VW, height / VH);
  Game.view = { s, ox: (width - VW * s) / 2, oy: (height - VH * s) / 2 };
}
// 螢幕座標 → 虛擬座標
function toVirtual(x, y) {
  const v = Game.view;
  return { x: (x - v.ox) / v.s, y: (y - v.oy) / v.s };
}

function draw() {
  // 1. 每一格先更新聲音
  Voice.update();
  Voice.updateCalibration();
  Music.update();                                 // 背景音樂：跟著場景自動換
  AriaVoice.update(Math.min(deltaTime / 1000, 0.05));   // 鍵盤模式：艾莉亞替你唱
  UI.updatePanelMeter();

  const sc = Game.scene;
  if (!sc) return;
  const dt = Math.min(deltaTime / 1000, 0.05);
  if (sc.update) sc.update(dt);

  // 2. 畫場景：虛擬場景要先縮放、置中
  background(200, 215, 245);
  if (sc.virtual) {
    push();
    translate(Game.view.ox, Game.view.oy);
    scale(Game.view.s);
    sc.draw();
    pop();
  } else {
    sc.draw();
  }
}

// 點畫面：換算座標後交給場景（點到 HTML 按鈕時不處理）
function mousePressed(e) {
  if (e && e.target && e.target.tagName !== 'CANVAS') return;
  const sc = Game.scene;
  if (!sc || !sc.pressed || Game.busy) return false;
  if (sc.virtual) {
    const v = toVirtual(mouseX, mouseY);
    sc.pressed(v.x, v.y);
  } else {
    sc.pressed(mouseX, mouseY);
  }
  return false;   // 手機上避免同一次點擊觸發兩次
}

function keyPressed() {
  // Enter：對話框的下一句
  if (keyCode === ENTER && Game.dialogNext) Game.dialogNext();
  if (Game.scene && Game.scene.key) Game.scene.key(key);
}

// HTML 按鈕：對話框「繼續」、問答提示、音符精靈、回浮島
function initGameButtons() {
  document.getElementById('dialogNext').addEventListener('click', () => Game.dialogNext && Game.dialogNext());
  document.getElementById('quizHintBtn').addEventListener('click', () => Quiz.hint());
  document.getElementById('btnSpirit').addEventListener('click', () => {
    if (Game.spiritHint) Game.spiritHint();
    else Game.spiritSay('我在這裡陪你 ♪');
  });
  document.getElementById('btnHome').addEventListener('click', () => {
    if (confirmLeave()) Game.go('select');
  });
}

// 回浮島前確認（關卡進度會重來）
function confirmLeave() {
  return window.confirm('要回到浮島選關嗎？這一關要重新開始喔。');
}
