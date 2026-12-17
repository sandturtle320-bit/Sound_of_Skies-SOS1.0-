/* =========================================================
   practice.js　🎤 練習室（第 1 批的麥克風測試畫面）
   ---------------------------------------------------------
   從浮島選關進來，可以自由練習音量（綠區）和 Do / Mi / Sol 的音準。
   這個場景用「螢幕座標」畫（不是 1280×720），手機直立也看得清楚。
   ========================================================= */

Game.register('practice', (() => {

/* ---------- 可以微調的數值 ---------- */
const GREEN_MIN = 0.3;      // 綠區下限（音量）
const GREEN_MAX = 0.75;     // 綠區上限
const HOLD_BREATH = 2.5;    // 第 1 關：綠區要撐幾秒
const HOLD_PITCH = 1.5;     // 第 2 關：音準要撐幾秒
const TOLERANCE = 0.5;      // 音準容許誤差（半音）；0.5 = 唱在兩個半音的中間以內都算對

// 三個音高機關：Do（C4）、Mi（E4）、Sol（G4）；參考音用這個中音區播放
const TARGETS = [
  { name: 'Do',  midi: 60, color: [255, 138, 128], lit: false },
  { name: 'Mi',  midi: 64, color: [255, 209, 102], lit: false },
  { name: 'Sol', midi: 67, color: [124, 214, 170], lit: false }
];

let backBtn = null;
let selected = 1;            // 目前選的目標（預設 Mi）
let breathTime = 0;          // 綠區已經撐了幾秒
let breathDone = false;
let breathGrace = 0;         // 短暫掉出綠區的寬限時間（避免一抖就歸零）
let pitchTime = 0;           // 音準已經撐了幾秒
let history = [];            // 偏差軌跡
let particles = [];
let L = {};                  // 版面位置（依視窗大小計算）

// 依螢幕大小決定各區塊的位置：寬螢幕左右排，手機直立上下排
function computeLayout() {
  const wide = width > height * 1.1;
  const top = 64;                                     // 上方留給工具列
  const bottomPad = document.body.classList.contains('keyboard-mode') ? 130 : 20;
  if (wide) {
    const graphY = height - 140 - bottomPad;
    L = {
      // 音量條下面還要放計時圓環（約 100px），所以高度算到軌跡圖上方為止
      meter:  { x: width * 0.08, y: top + 30, w: 46, h: Math.max(120, graphY - top - 30 - 110) },
      center: { x: width * 0.36, y: top + 90 },
      targets:{ x: width * 0.72, y: top + 70, r: Math.min(60, width * 0.045), gap: Math.min(150, width * 0.1) },
      needle: { x: width * 0.55, y: top + 300, w: width * 0.38 },
      graph:  { x: width * 0.05, y: graphY, w: width * 0.9, h: 120 }
    };
  } else {
    // 手機直立：由上往下 → 音量條（左）＋唱名（右）→ 計時圓環 → 三個機關 → 參考音按鈕 → 偏差指針 → 軌跡
    const meterH = height * 0.22;
    const r = Math.min(40, width * 0.1);
    const targetsY = top + 20 + meterH + 110;
    const needleY = targetsY + r * 2 + 18 + 38 + 46;
    const graphH = 70;
    L = {
      meter:  { x: 24, y: top + 20, w: 34, h: meterH },
      center: { x: width * 0.6, y: top + 56 },
      targets:{ x: width * 0.5, y: targetsY, r, gap: Math.min(110, width * 0.27) },
      needle: { x: width * 0.08, y: needleY, w: width * 0.84 },
      graph:  { x: width * 0.05, y: Math.max(needleY + 60, height - graphH - bottomPad - 10), w: width * 0.9, h: graphH }
    };
  }
}

function practiceDraw() {
  computeLayout();
  drawSky();
  const dt = deltaTime / 1000;
  updateBreath(dt);
  updatePitch(dt);
  drawMeter();
  drawCenter();
  drawTargets();
  drawNeedle();
  drawGraph();
  drawParticles(dt);
  backBtn = drawButtonScreen('← 回到浮島', 12, 12, 140, 40);
}

// 練習室用螢幕座標畫按鈕（不是 1280×720）
function drawButtonScreen(label, x, y, w, h) {
  noStroke();
  fill(255);
  rect(x, y, w, h, 12);
  fill(80, 90, 140);
  textAlign(CENTER, CENTER);
  textSize(16);
  text(label, x + w / 2, y + h / 2);
  return { x, y, w, h };
}

/* ---------- 背景 ---------- */

function drawSky() {
  for (let y = 0; y < height; y += 4) {
    const t = y / height;
    stroke(lerpColor(color(170, 214, 255), color(255, 236, 214), t));
    line(0, y, width, y);
  }
  noStroke();
}

/* ---------- 左：音量條＋綠區穩定計時（第 1 關預演） ---------- */

function updateBreath(dt) {
  const lv = Voice.state.level;
  const inGreen = Voice.state.active && lv >= GREEN_MIN && lv <= GREEN_MAX;
  if (inGreen) {
    breathGrace = 0.25;
    breathTime += dt;
  } else {
    breathGrace -= dt;
    if (breathGrace <= 0) breathTime = Math.max(0, breathTime - dt * 2);  // 慢慢退回，不是一下歸零
  }
  if (!breathDone && breathTime >= HOLD_BREATH) {
    breathDone = true;
    burst(L.meter.x + L.meter.w / 2, L.meter.y, [124, 214, 170]);
    Voice.playReference(72, 0.25);       // 輕輕的「叮」
    UI.toast('氣息很穩！第 1 關的閘門就是這樣打開的 ✨');
  }
  if (breathTime === 0) breathDone = false;
}

function drawMeter() {
  const m = L.meter;
  const lv = Voice.state.level;
  // 外框
  fill(255, 255, 255, 170);
  rect(m.x, m.y, m.w, m.h, 12);
  // 綠區
  fill(124, 214, 170, 120);
  const gy1 = m.y + m.h * (1 - GREEN_MAX), gy2 = m.y + m.h * (1 - GREEN_MIN);
  rect(m.x, gy1, m.w, gy2 - gy1);
  // 音量
  const inGreen = lv >= GREEN_MIN && lv <= GREEN_MAX;
  fill(inGreen ? color(60, 180, 130) : color(120, 160, 230));
  const h = m.h * lv;
  rect(m.x + 6, m.y + m.h - h, m.w - 12, h, 8);
  // 噪音門檻線
  const gateY = m.y + m.h * (1 - Voice.settings.gate);
  stroke(150, 150, 170);
  strokeWeight(2);
  drawingContext.setLineDash([5, 5]);
  line(m.x - 6, gateY, m.x + m.w + 6, gateY);
  drawingContext.setLineDash([]);
  noStroke();
  // 文字
  fill(70, 80, 110);
  textAlign(CENTER, TOP);
  textSize(14);
  text('音量', m.x + m.w / 2, m.y + m.h + 8);
  // 穩定計時圓環
  const cx = m.x + m.w / 2, cy = m.y + m.h + 64, r = 26;
  noFill();
  stroke(255, 255, 255, 200);
  strokeWeight(8);
  circle(cx, cy, r * 2);
  stroke(60, 180, 130);
  arc(cx, cy, r * 2, r * 2, -HALF_PI, -HALF_PI + TWO_PI * Math.min(1, breathTime / HOLD_BREATH));
  noStroke();
  fill(70, 80, 110);
  textSize(13);
  textAlign(CENTER, CENTER);
  text(breathTime.toFixed(1), cx, cy);
  textAlign(LEFT, CENTER);
  text(`綠區撐 ${HOLD_BREATH} 秒`, cx + r + 12, cy);
}

/* ---------- 中：現在唱的音 ---------- */

function drawCenter() {
  const c = L.center;
  const s = Voice.state;
  textAlign(CENTER, TOP);
  fill(70, 80, 110);
  textSize(16);
  const kbText = width < 600 ? '⌨ 鍵盤／觸控模式' : '⌨ 鍵盤模式（空白鍵發聲、↑↓ 調音高）';
  text(s.mode === 'keyboard' ? kbText : '🎤 麥克風模式', c.x, c.y - 40);
  fill(80, 90, 140);
  textSize(min(96, width * 0.12));
  text(s.midi != null ? Voice.noteName(s.midi) : (s.active ? '…' : '—'), c.x, c.y);
  textSize(18);
  fill(110, 120, 150);
  const detail = s.midi != null
    ? `${Voice.letterName(s.midi)}　${s.hz.toFixed(0)} Hz　MIDI ${s.midi.toFixed(1)}`
    : (s.active ? '聽到聲音了，試著唱一個穩定的長音' : '試著發出「啊～」');
  text(detail, c.x, c.y + min(110, width * 0.14));
  textSize(13);
  text(width < 600 ? '音準判斷忽略八度' : '判斷音準時會忽略八度：男生唱低一個八度也算對', c.x, c.y + min(140, width * 0.14) + 30);
}

/* ---------- 右：Do / Mi / Sol 機關（第 2 關預演） ---------- */

function targetPos(i) {
  const t = L.targets;
  return { x: t.x + (i - 1) * t.gap, y: t.y + t.r };
}

function updatePitch(dt) {
  const tg = TARGETS[selected];
  if (Voice.isOnTarget(tg.midi, TOLERANCE)) {
    pitchTime += dt;
  } else {
    pitchTime = Math.max(0, pitchTime - dt * 1.5);
  }
  if (!tg.lit && pitchTime >= HOLD_PITCH) {
    tg.lit = true;
    const p = targetPos(selected);
    burst(p.x, p.y, tg.color);
    Voice.playReference(tg.midi + 12, 0.3);
    UI.toast(`${tg.name} 機關點亮了！唱得好準 🎉`);
    // 自動換下一個還沒點亮的目標
    const next = TARGETS.findIndex(t => !t.lit);
    if (next >= 0) { selected = next; pitchTime = 0; }
  }
  // 偏差軌跡
  const d = Voice.pcDiff(Voice.state.midi, tg.midi);
  history.push(Voice.state.active ? d : null);
  if (history.length > 360) history.shift();
}

function drawTargets() {
  const t = L.targets;
  TARGETS.forEach((tg, i) => {
    const p = targetPos(i);
    const pulse = tg.lit ? 1 + sin(frameCount * 0.08) * 0.06 : 1;
    // 發光
    if (tg.lit) {
      fill(tg.color[0], tg.color[1], tg.color[2], 80);
      circle(p.x, p.y, t.r * 2.8 * pulse);
    }
    // 選取框
    if (i === selected) {
      noFill();
      stroke(80, 90, 140);
      strokeWeight(3);
      circle(p.x, p.y, t.r * 2 + 14);
      noStroke();
    }
    fill(tg.lit ? color(...tg.color) : color(tg.color[0], tg.color[1], tg.color[2], 110));
    circle(p.x, p.y, t.r * 2 * pulse);
    // 進度圈
    if (i === selected && !tg.lit) {
      noFill();
      stroke(80, 90, 140);
      strokeWeight(6);
      arc(p.x, p.y, t.r * 2 - 10, t.r * 2 - 10, -HALF_PI, -HALF_PI + TWO_PI * Math.min(1, pitchTime / HOLD_PITCH));
      noStroke();
    }
    fill(255);
    textAlign(CENTER, CENTER);
    textSize(t.r * 0.55);
    text(tg.name, p.x, p.y);
  });
  // 「聽參考音」按鈕（在三個圓圈下面）
  const b = refButtonRect();
  fill(255, 255, 255, 210);
  rect(b.x, b.y, b.w, b.h, 10);
  fill(80, 90, 140);
  textSize(15);
  textAlign(CENTER, CENTER);
  text(`🔊 聽參考音（${TARGETS[selected].name}）`, b.x + b.w / 2, b.y + b.h / 2);
  textSize(12);
  fill(110, 120, 150);
  text('點圓圈可以換目標音', b.x + b.w / 2, b.y + b.h + 14);
}

function refButtonRect() {
  const t = L.targets;
  const w = 190, h = 38;
  return { x: t.x - w / 2, y: t.y + t.r * 2 + 18, w, h };
}

/* ---------- 偏差指針：-6（太低）～ +6（太高）半音 ---------- */

function drawNeedle() {
  const n = L.needle;
  const tg = TARGETS[selected];
  const d = Voice.pcDiff(Voice.state.midi, tg.midi);
  const toX = v => n.x + n.w / 2 + (v / 6) * (n.w / 2);
  // 底條
  fill(255, 255, 255, 180);
  rect(n.x, n.y, n.w, 18, 9);
  // 容許範圍（± TOLERANCE）
  fill(124, 214, 170, 160);
  rect(toX(-TOLERANCE), n.y, toX(TOLERANCE) - toX(-TOLERANCE), 18, 6);
  // 指針
  if (d !== null && Voice.state.active) {
    fill(80, 90, 140);
    triangle(toX(d), n.y - 2, toX(d) - 9, n.y - 18, toX(d) + 9, n.y - 18);
  }
  // 溫柔提示文字：不用「錯」，只說往哪邊調
  textAlign(CENTER, TOP);
  textSize(20);
  let msg = `唱出 ${tg.name}（高低八度都可以）`;
  if (tg.lit) msg = `${tg.name} 已點亮 ✨`;
  else if (d !== null && Voice.state.active) {
    if (Math.abs(d) <= TOLERANCE) msg = '就是這個音！保持住～';
    else if (d < 0) msg = '再高一點點 ↑';
    else msg = '再低一點點 ↓';
  }
  fill(80, 90, 140);
  text(msg, n.x + n.w / 2, n.y + 28);
  textSize(12);
  fill(130, 140, 170);
  textAlign(LEFT, TOP);
  text('太低', n.x, n.y + 22);
  textAlign(RIGHT, TOP);
  text('太高', n.x + n.w, n.y + 22);
}

/* ---------- 下：偏差軌跡 ---------- */

function drawGraph() {
  const g = L.graph;
  fill(255, 255, 255, 150);
  rect(g.x, g.y, g.w, g.h, 10);
  // 中間的「準」線和容許範圍
  const toY = v => g.y + g.h / 2 - (v / 6) * (g.h / 2);
  fill(124, 214, 170, 90);
  rect(g.x, toY(TOLERANCE), g.w, toY(-TOLERANCE) - toY(TOLERANCE));
  // 軌跡
  stroke(80, 90, 140);
  strokeWeight(2.5);
  noFill();
  let drawing = false;
  for (let i = 0; i < history.length; i++) {
    const v = history[i];
    const x = g.x + (i / 360) * g.w;
    if (v === null) {
      if (drawing) { endShape(); drawing = false; }
      continue;
    }
    if (!drawing) { beginShape(); drawing = true; }
    vertex(x, toY(v));
  }
  if (drawing) endShape();
  noStroke();
  fill(110, 120, 150);
  textSize(12);
  textAlign(LEFT, TOP);
  text(`偏差軌跡（目標：${TARGETS[selected].name}，綠色帶 = 唱準）`, g.x + 10, g.y + 6);
}

/* ---------- 粒子特效 ---------- */

function burst(x, y, col) {
  for (let i = 0; i < 40; i++) {
    const a = random(TWO_PI), s = random(80, 260);
    particles.push({ x, y, vx: cos(a) * s, vy: sin(a) * s - 60, life: 1, col });
  }
}

function drawParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 160 * dt;
    p.life -= dt * 0.9;
    if (p.life <= 0) { particles.splice(i, 1); continue; }
    fill(p.col[0], p.col[1], p.col[2], p.life * 255);
    circle(p.x, p.y, 8 * p.life + 2);
  }
}

/* ---------- 點擊：換目標、聽參考音 ---------- */

function practicePressed() {
  if (inRect(mouseX, mouseY, backBtn)) { Game.go('select'); return; }
  // 點圓圈 → 換目標
  TARGETS.forEach((tg, i) => {
    const p = targetPos(i);
    if (dist(mouseX, mouseY, p.x, p.y) < L.targets.r) {
      selected = i;
      pitchTime = 0;
    }
  });
  // 點「聽參考音」
  const b = refButtonRect();
  if (mouseX > b.x && mouseX < b.x + b.w && mouseY > b.y && mouseY < b.y + b.h) {
    Voice.playReference(TARGETS[selected].midi, 1);
  }
}

// R 鍵：把三個機關重設，可以重新測試
function practiceReset() {
  {
    TARGETS.forEach(t => t.lit = false);
    selected = 0;
    pitchTime = 0;
  }
}

  return {
    virtual: false,
    usesVoice: true,
    enter() {
      Game.hud(false);
      Game.spiritButton(false);
      practiceReset();
    },
    update() { },
    draw: practiceDraw,
    pressed: practicePressed,
    key(k) { if (k === 'r' || k === 'R') practiceReset(); }
  };
})());
