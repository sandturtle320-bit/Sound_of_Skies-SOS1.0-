/* =========================================================
   quiz.js　關主問答（HTML 視窗，手機好按）
   ---------------------------------------------------------
   Quiz.start(關主名字, 題目陣列, 完成時(答錯幾題))
   答對：綠色＋答對音效＋下一題；答錯：選項變灰＋柔和的提示音＋扣 1 顆星光能量，可以再選一次。
   不知道答案可以按「🧚 問音符精靈」，看 CSV 裡的「提示」（不扣能量）。
   ========================================================= */

const Quiz = (() => {
  const $ = id => document.getElementById(id);
  let list = [], index = 0, wrong = 0, onDone = null, locked = false;

  function start(guardName, questions, done) {
    list = questions;
    index = 0;
    wrong = 0;
    onDone = done;
    $('quizWho').textContent = guardName;
    $('quiz').classList.remove('hidden');
    show();
  }

  function show() {
    const q = list[index];
    locked = false;
    $('quizCount').textContent = `第 ${index + 1} / ${list.length} 題`;
    $('quizText').textContent = q.q;
    $('quizFeedback').textContent = '';
    $('quizFeedback').className = '';
    $('quizHint').classList.add('hidden');
    const box = $('quizOptions');
    box.innerHTML = '';
    q.opts.forEach((opt, i) => {
      const b = document.createElement('button');
      b.textContent = 'ABCD'[i] + '. ' + opt;
      b.addEventListener('click', () => choose(i, b));
      box.appendChild(b);
    });
  }

  function choose(i, btn) {
    if (locked || btn.disabled) return;
    const q = list[index];
    if (i === q.ans) {
      // 答對：亮綠色、播答對音效，1 秒後下一題
      locked = true;
      btn.classList.add('correct');
      Assets.correct.play();
      $('quizFeedback').textContent = '答對了！✨';
      $('quizFeedback').className = 'good';
      setTimeout(next, 1000);
    } else {
      // 答錯：不用紅色叉叉，選項變灰、輕輕晃一下，扣 1 顆能量
      wrong++;
      btn.disabled = true;
      btn.classList.add('wrong');
      Assets.wrong.play();
      $('quizFeedback').textContent = '再想一想～ 也可以請音符精靈幫忙 🧚';
      $('quizFeedback').className = 'soft';
      if (Game.loseEnergy()) {
        // 能量用完：關掉問答，Game 會帶到失敗結局
        locked = true;
        setTimeout(() => $('quiz').classList.add('hidden'), 1200);
      }
    }
  }

  function next() {
    index++;
    if (index < list.length) show();
    else {
      $('quiz').classList.add('hidden');
      onDone && onDone(wrong);
    }
  }

  // 問音符精靈：顯示這一題的提示
  function hint() {
    $('quizHintText').textContent = list[index].hint;
    $('quizHint').classList.remove('hidden');
  }

  return { start, hint };
})();
