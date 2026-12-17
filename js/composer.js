/* =========================================================
   composer.js　自動作曲：在伴奏的和弦上寫一段「好唱的旋律」
   ---------------------------------------------------------
   規則（簡化的流行歌寫法）：
     ‧ 四小節一句：第 1 小節是「動機」，第 3 小節重複動機（跟著和弦移位），
       第 2 小節自由發展，第 4 小節收尾（長音＋最後一拍休息換氣）
     ‧ 兩句一組：第一句收在不穩定的音（Sol 或 Mi），第二句收回主音 Do
     ‧ 重拍（第 1、3 拍）用和弦音，弱拍可以用經過音 → 和伴奏和在一起
     ‧ 大多一步一步走（級進），偶爾跳；音域在 Do～Si 之內，好唱
     ‧ 有節奏：長短音混合；歌速快的時候不用太短的音
   特別音符：
     ‧ 滑音：兩個音距離比較遠時，偶爾改成「從前一個音滑過去」
     ‧ 每句最後的休息拍放「哈！」石頭
   同一首歌、同一個種子 → 同一段旋律；按「換一段旋律」會換種子。
   ========================================================= */

const Composer = (() => {
  const SCALE = [0, 2, 4, 5, 7, 9, 11];         // 大調音階（相對於首調的 Do）

  // 可重複的亂數（種子一樣，結果就一樣）
  function rng(seed) {
    let s = seed >>> 0;
    return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  }

  // 節奏型（拍數，負的是休息）
  const RHYTHMS_SLOW = [[1, 1, 2], [0.5, 0.5, 1, 2], [1.5, 0.5, 2], [1, 0.5, 0.5, 2], [2, 1, 1], [1, 1, 1, 1], [0.5, 0.5, 0.5, 0.5, 2]];
  const RHYTHMS_FAST = [[1, 1, 2], [2, 2], [1, 1, 1, 1], [3, 1], [2, 1, 1], [1, 1, 2]];
  const ENDINGS = [[3, -1], [2, 1, -1], [1, 2, -1]];
  const EASY = [[4], [2, 2]];

  function compose(info, opts = {}) {
    const R = rng(opts.seed || 1);
    const pick = arr => arr[Math.floor(R() * arr.length)];
    const fast = info.bpm > 118;                  // 歌速快：不用半拍
    const doPc = info.doPc;
    const relOf = pc => ((pc - doPc) % 12 + 12) % 12;
    // 音階位置（0 = Do … 6 = Si）→ 相對半音
    const relPos = p => SCALE[p];
    const chordPositions = bar => {
      const tones = [bar.root, (bar.root + (bar.minor ? 3 : 4)) % 12, (bar.root + 7) % 12].map(relOf);
      return [0, 1, 2, 3, 4, 5, 6].filter(p => tones.includes(SCALE[p]));
    };
    const nearestIn = (pos, list) => list.length ? list.reduce((a, b) => Math.abs(b - pos) < Math.abs(a - pos) ? b : a) : pos;

    const notes = [], rocks = [];
    let pos = 2;                                   // 從 Mi 附近開始
    let phraseBar = 0, motif = null, phraseNo = 0;

    // 快歌（> 118 BPM）用「半速」寫：兩小節當一小節，音比較少、比較長，跟得上
    let units = info.bars;
    if (fast) {
      units = [];
      for (let i = 0; i + 1 < info.bars.length; i += 2) {
        const a = info.bars[i], b = info.bars[i + 1];
        units.push({ start: a.start, end: b.end, root: a.root ?? b.root, minor: a.root !== null ? a.minor : b.minor, name: a.name, halves: [a, b] });
      }
    }
    // 某個時間點的和弦音（半速時，後半段用第二小節的和弦）
    const chordAt = (unit, beatInUnit) => {
      const src = unit.halves ? unit.halves[beatInUnit < 2 ? 0 : 1] : unit;
      return src.root === null ? chordPositions(unit) : chordPositions(src);
    };

    units.forEach((bar, bi) => {
      if (bar.root === null) { phraseBar = 0; return; }   // 安靜的小節：休息，下一句重新開始
      const len = bar.end - bar.start, beat = len / 4;
      let cps = chordPositions(bar);
      const inPhrase = phraseBar % 4;
      const isEnd = inPhrase === 3;

      // 1. 選這一小節的節奏
      let rhythm;
      if (opts.easy) rhythm = isEnd ? [3, -1] : pick(EASY);
      else if (isEnd) rhythm = pick(ENDINGS);
      else if (inPhrase === 2 && motif) rhythm = motif.rhythm;           // 重複動機
      else rhythm = pick(info.bpm / (fast ? 2 : 1) > 118 ? RHYTHMS_FAST : RHYTHMS_SLOW);

      // 2. 決定每個音的高度
      let tBeat = 0;
      const barNotes = [];
      rhythm.forEach((d, k) => {
        const dur = Math.abs(d);
        if (d < 0) {                                                        // 休息 → 放「哈！」石頭
          rocks.push({ time: bar.start + tBeat * beat });
          tBeat += dur;
          return;
        }
        const strong = tBeat === 0 || tBeat === 2;
        cps = chordAt(bar, tBeat);
        let next;
        if (k === 0 && inPhrase === 2 && motif) {
          next = nearestIn(pos, cps);                                       // 動機重複：從最近的和弦音開始
        } else if (inPhrase === 2 && motif && motif.moves[k - 1] !== undefined) {
          next = pos + motif.moves[k - 1];                                  // 照動機的上下走法
        } else {
          const r = R();
          const step = r < 0.55 ? 1 : r < 0.8 ? 2 : r < 0.9 ? 0 : 3;       // 大多級進
          let dir = R() < 0.5 ? -1 : 1;
          if (pos >= 5) dir = -1;                                           // 太高就往下
          if (pos <= 1) dir = 1;                                            // 太低就往上
          next = pos + dir * step;
        }
        next = constrain(next, 0, 6);
        if (strong || opts.easy) next = nearestIn(next, cps);              // 重拍用和弦音
        // 收尾的長音：第二句收在 Do（和弦裡有 Do 的話），第一句收在 Sol 或 Mi
        if (isEnd && dur >= 2) {
          const want = phraseNo % 2 === 1 ? [0] : [4, 2];
          const ok = want.filter(p => cps.includes(p));
          next = ok.length ? nearestIn(pos, ok) : nearestIn(next, cps);
        }
        barNotes.push({ beat: tBeat, dur, pos: next });
        pos = next;
        tBeat += dur;
      });

      // 3. 記住第 1 小節的動機（節奏＋上下走法）
      if (inPhrase === 0) {
        motif = { rhythm, moves: barNotes.slice(1).map((n, i) => n.pos - barNotes[i].pos) };
      }

      // 4. 轉成時間；偶爾把「距離遠的兩個音」改成滑音
      barNotes.forEach((n, i) => {
        const start = bar.start + n.beat * beat;
        const end = start + n.dur * beat - Math.min(0.06, beat * 0.15);    // 音和音之間留一點點空隙
        const note = { start, end, rel: relPos(n.pos), hit: 0, first: i === 0, chord: bar.halves && n.beat >= 2 ? bar.halves[1].name : bar.name };
        const nx = barNotes[i + 1];
        if (!opts.easy && nx && Math.abs(nx.pos - n.pos) >= 2 && n.dur >= 1 && R() < 0.35) {
          note.slideTo = relPos(nx.pos);                                    // 從這個音滑到下一個音
        }
        notes.push(note);
      });
      phraseBar++;
      if (isEnd) phraseNo++;
    });
    return { notes, rocks: rocks.map(r => ({ ...r, state: 'coming' })) };
  }

  return { compose };
})();
