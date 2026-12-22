/**
 * 阅读练习：选词填空 / 信息匹配 / 仔细阅读（含整套阅读）+ 计时 + 判分 + 错题入本。
 * 路由：#/reading?exam=...&part=cloze|matching|sectionC|all&p=0|1&task=&date=
 */
import { state, addWrong, addSession, completeLinkedTask, localDateStr } from '../store.js';
import { getDailyPlan } from '../planner.js';
import {
  esc, icon, toast, getExam, isScorable, loadingHtml, errorHtml, refreshShell,
  resultBanner, sourceNote, fmtClock,
} from '../ui.js';

const LIMITS = { cloze: 8 * 60, matching: 12 * 60, sectionC: 10 * 60, all: 40 * 60 };
const SINGLE_KIND = { cloze: 'cloze', matching: 'matching', sectionC0: 'sectionC', sectionC1: 'sectionC' };

export async function render(root, params) {
  refreshShell();
  const examId = params.get('exam') || '';
  const part = params.get('part') || '';
  const pIdx = params.get('p') === '1' ? 1 : 0;
  const linkedTask = params.get('task');
  const linkedDate = params.get('date');

  root.innerHTML = loadingHtml('正在加载试卷…');
  let exam;
  try {
    exam = await getExam(examId);
  } catch (err) {
    root.innerHTML = errorHtml(err);
    return;
  }

  const label = exam.short || exam.label || exam.id;
  const comps = part === 'all' ? ['cloze', 'matching', 'sectionC0', 'sectionC1']
    : part === 'cloze' ? ['cloze']
    : part === 'matching' ? ['matching']
    : part === 'sectionC' ? [pIdx === 1 ? 'sectionC1' : 'sectionC0']
    : [];

  const states = {
    cloze: { filled: {}, active: null, submitted: false, result: null },
    matching: { picked: {}, submitted: false, result: null },
    sectionC0: { picked: {}, submitted: false, result: null },
    sectionC1: { picked: {}, submitted: false, result: null },
  };

  const timer = { elapsed: 0, running: false, iv: null, limit: LIMITS[part] || 0 };
  let taskCompleted = false;

  const baseParams = () => {
    const usp = new URLSearchParams();
    usp.set('exam', exam.id);
    return usp;
  };
  // 找到今天任务对应的原始任务对象，判断当前题型是否就是任务指定的那一个
  const taskObj = (linkedTask && linkedDate)
    ? (getDailyPlan(linkedDate, state.settings).tasks.find(t => t.id === linkedTask) || null)
    : null;
  function taskFits(p, pp = 0) {
    if (!taskObj) return false;
    if (p === 'cloze') return taskObj.type === 'cloze';
    if (p === 'matching') return taskObj.type === 'matching';
    if (p === 'sectionC') return taskObj.type === 'sectionC' && (taskObj.p === 1 ? 1 : 0) === (pp === 1 ? 1 : 0);
    if (p === 'all') return taskObj.type === 'readingFull';
    return false;
  }
  function linkFor(p, extra = {}) {
    const usp = baseParams();
    if (p) usp.set('part', p);
    if (extra.p !== undefined) usp.set('p', String(extra.p));
    if (extra.keepTask && linkedTask && taskFits(p, extra.p ?? 0)) {
      usp.set('task', linkedTask);
      if (linkedDate) usp.set('date', linkedDate);
    }
    return '#/reading?' + usp.toString();
  }
  // 只有停留在任务原本指定的题型（且是同一篇）时，提交才回写今日任务
  const taskMatches = Boolean(linkedTask && linkedDate) && taskFits(part, pIdx);
  const activeTask = taskMatches ? linkedTask : null;

  const headSub = part === 'cloze' ? '选词填空 · 建议 8 分钟 · 10 题'
    : part === 'matching' ? '信息匹配 · 建议 12 分钟 · 10 题'
    : part === 'sectionC' ? `仔细阅读 ${pIdx === 1 ? 'Passage Two' : 'Passage One'} · 建议 10 分钟 · 5 题`
    : part === 'all' ? '整套阅读 · 建议 40 分钟 · 选词填空 + 信息匹配 + 仔细阅读两篇'
    : '选择一种题型开始；每完成一部分都可以单独判分。';

  root.innerHTML = `
    <div class="page">
      <div class="page-head">
        <a class="back-link" href="#/paper?exam=${encodeURIComponent(exam.id)}">${icon('left', 14)} ${esc(exam.label || exam.id)}</a>
        <div class="eyebrow">READING</div>
        <h1>阅读练习</h1>
        <p class="sub">${esc(label)} · ${esc(headSub)}</p>
      </div>
      <div class="seg-tabs" id="rd-tabs">
        <a class="seg-tab ${part === 'cloze' ? 'active' : ''}" href="${linkFor('cloze', { keepTask: true })}">选词填空<small>10 空 · 8 分钟</small></a>
        <a class="seg-tab ${part === 'matching' ? 'active' : ''}" href="${linkFor('matching', { keepTask: true })}">信息匹配<small>10 题 · 12 分钟</small></a>
        <a class="seg-tab ${part === 'sectionC' && pIdx === 0 ? 'active' : ''}" href="${linkFor('sectionC', { p: 0, keepTask: true })}">仔细阅读一<small>5 题 · 10 分钟</small></a>
        <a class="seg-tab ${part === 'sectionC' && pIdx === 1 ? 'active' : ''}" href="${linkFor('sectionC', { p: 1, keepTask: true })}">仔细阅读二<small>5 题 · 10 分钟</small></a>
        <a class="seg-tab ${part === 'all' ? 'active' : ''}" href="${linkFor('all')}">整套阅读<small>30 题 · 40 分钟</small></a>
      </div>
      <div class="toolbar mt-8" id="timer-wrap"></div>
      <div id="reading-body"></div>
      ${sourceNote()}
    </div>`;

  const body = root.querySelector('#reading-body');
  const tabsEl = root.querySelector('#rd-tabs');

  // ------------------------------------------------------------------ 计时
  function renderTimer() {
    const wrap = root.querySelector('#timer-wrap');
    if (!wrap) return;
    if (!part) { wrap.innerHTML = ''; return; }
    const over = timer.elapsed > timer.limit;
    wrap.innerHTML = `
      <div class="timer ${timer.running ? '' : 'stopped'} ${over ? 'over' : ''}">
        ${icon('clock', 15)} <span>${fmtClock(timer.elapsed)} / 建议 ${Math.round(timer.limit / 60)}:00</span>
      </div>
      <button class="btn ghost xs" type="button" data-act="timer-toggle">${timer.running ? '暂停计时' : (timer.elapsed ? '继续计时' : '开始计时')}</button>
      ${over ? '<span class="chip coral">已超时，加快节奏</span>' : ''}`;
  }
  function startTimer() {
    if (timer.running || !part) return;
    timer.running = true;
    clearInterval(timer.iv);
    timer.iv = setInterval(() => {
      if (!timer.running) return;
      timer.elapsed++;
      renderTimer();
    }, 1000);
    renderTimer();
  }
  function pauseTimer() {
    timer.running = false;
    clearInterval(timer.iv);
    timer.iv = null;
    renderTimer();
  }

  // ------------------------------------------------------------------ 工具
  const baseQNum = () => exam.sectionC?.[0]?.questions?.[0]?.num || 46;
  const clozeBlankNums = () => [...String(exam.cloze?.passage || '').matchAll(/\[\[(\d+)\]\]/g)].map(m => +m[1]);
  const clozeAnswerByNum = () => {
    const nums = clozeBlankNums();
    const ans = exam.answers?.cloze || [];
    const out = {};
    nums.forEach((n, i) => { out[n] = ans[i]; });
    return out;
  };
  const bankWord = (letter) => exam.cloze?.wordbank?.find(w => w.letter === letter)?.word || '';

  function sentenceAround(passage, num) {
    const token = `[[${num}]]`;
    const i = passage.indexOf(token);
    if (i < 0) return '';
    let s = i;
    while (s > 0 && i - s < 150) {
      if (/[.!?]/.test(passage[s - 1]) && /\s/.test(passage[s - 2] || ' ')) break;
      s--;
    }
    let e = i + token.length;
    while (e < passage.length && e - (i + token.length) < 180) {
      if (/[.!?]/.test(passage[e]) && (e + 1 >= passage.length || /\s/.test(passage[e + 1]))) { e++; break; }
      e++;
    }
    return passage.slice(s, e).replace(/\[\[(\d+)\]\]/g, '____').replace(/\s+/g, ' ').trim();
  }

  // ------------------------------------------------------------------ 提交
  function submitComp(comp) {
    const st = states[comp];
    if (!st || st.submitted) return;
    let correct = 0, total = 0, title = '';
    const examLabel = exam.short || exam.label || exam.id;

    if (comp === 'cloze') {
      const nums = clozeBlankNums();
      const ansMap = clozeAnswerByNum();
      const passage = exam.cloze.passage;
      total = nums.length;
      for (const n of nums) {
        const ans = ansMap[n];
        const sel = st.filled[n] || '';
        if (!isScorable(ans)) continue;
        if (sel === ans) { correct++; continue; }
        addWrong({
          id: `R|${exam.id}|cloze|${n}`, kind: 'cloze', examId: exam.id, examLabel,
          qnum: n, question: `选词填空 第 ${n} 题`, context: sentenceAround(passage, n),
          opts: [], chosen: sel, answer: ans,
          chosenText: sel ? bankWord(sel) : '', answerText: bankWord(ans), date: localDateStr(),
        });
      }
      title = `选词填空 · ${examLabel}`;
    } else if (comp === 'matching') {
      const stmts = exam.matching.statements;
      const ansList = exam.answers.matching || [];
      total = stmts.length;
      stmts.forEach((s, i) => {
        const ans = ansList[i];
        const sel = st.picked[s.num] || '';
        if (!isScorable(ans)) return;
        if (sel === ans) { correct++; return; }
        addWrong({
          id: `R|${exam.id}|matching|${s.num}`, kind: 'matching', examId: exam.id, examLabel,
          qnum: s.num, question: `信息匹配 第 ${s.num} 题`, context: s.text,
          opts: [], chosen: sel, answer: ans,
          chosenText: sel ? `段落 ${sel}` : '', answerText: `段落 ${ans}`, date: localDateStr(),
        });
      });
      title = `信息匹配 · ${examLabel}`;
    } else {
      const idx = comp === 'sectionC1' ? 1 : 0;
      const sc = exam.sectionC?.[idx];
      const ansList = exam.answers.reading || [];
      const base = baseQNum();
      total = sc?.questions?.length || 0;
      for (const q of sc?.questions || []) {
        const ans = ansList[q.num - base];
        const sel = st.picked[q.num] || '';
        if (!isScorable(ans)) continue;
        if (sel === ans) { correct++; continue; }
        addWrong({
          id: `R|${exam.id}|sectionC|${q.num}`, kind: 'sectionC', examId: exam.id, examLabel,
          qnum: q.num, question: `第 ${q.num} 题 · ${q.text}`, context: '',
          opts: q.opts || [], chosen: sel, answer: ans,
          chosenText: '', answerText: '', date: localDateStr(),
        });
      }
      title = `仔细阅读 ${idx === 1 ? '第二篇' : '第一篇'} · ${examLabel}`;
    }

    st.submitted = true;
    st.result = { correct, total };
    addSession({ kind: SINGLE_KIND[comp], correct, total, exam: exam.id, title });
    toast(`${title}：${correct}/${total} 正确`, total && correct / total >= 0.6 ? 'success' : '');

    const allDone = comps.every(c => states[c].submitted);
    if (allDone && part !== 'all') pauseTimer();

    if (allDone && activeTask && !taskCompleted) {
      const res = completeLinkedTask(activeTask, linkedDate);
      if (res) {
        taskCompleted = true;
        toast('已自动完成今日阅读任务 ✓', 'success');
      }
    }
    paint();
    if (allDone) {
      const rootEl = root.querySelector('#reading-body');
      if (rootEl) rootEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function redoComp(comp) {
    const st = states[comp];
    if (!st) return;
    st.filled = {}; st.picked = {}; st.active = null; st.submitted = false; st.result = null;
    paint();
  }

  // ------------------------------------------------------------------ 渲染片段
  function resultActions(comp) {
    const st = states[comp];
    if (!st.submitted) {
      return `<div class="btn-row mt-12">
        <button class="btn primary" type="button" data-act="submit" data-comp="${comp}">提交答案</button>
      </div>`;
    }
    const r = st.result || { correct: 0, total: 0 };
    return `${resultBanner(r.correct, r.total)}
      <div class="btn-row mt-12">
        <button class="btn soft sm" type="button" data-act="redo" data-comp="${comp}">重做本部分</button>
        <a class="btn ghost sm" href="#/wrongbook">查看错题本</a>
      </div>`;
  }

  function renderCloze() {
    const st = states.cloze;
    const locked = st.submitted;
    const c = exam.cloze;
    const bank = c.wordbank || [];
    const nums = clozeBlankNums();
    const ansMap = clozeAnswerByNum();
    const ansList = exam.answers?.cloze || [];
    const used = new Set(Object.values(st.filled));

    let passageHtml = '';
    let last = 0;
    const re = /\[\[(\d+)\]\]/g;
    let m;
    while ((m = re.exec(c.passage))) {
      passageHtml += esc(c.passage.slice(last, m.index)).replace(/\n/g, '<br>');
      const n = +m[1];
      const sel = st.filled[n] || '';
      const ans = ansMap[n];
      let cls = 'blank';
      if (sel) cls += ' filled';
      if (!locked && st.active === n) cls += ' active';
      if (locked) cls += sel === ans ? ' correct' : ' wrong';
      const word = sel ? bankWord(sel) : '';
      const text = locked ? (word || '—') : (word || '选词');
      passageHtml += `<button type="button" class="${cls}" data-blank="${n}" ${locked ? 'disabled' : ''} aria-label="第 ${n} 空"><span class="bn">${n}</span><span class="bw">${esc(text)}</span></button>`;
      last = re.lastIndex;
    }
    passageHtml += esc(c.passage.slice(last)).replace(/\n/g, '<br>');

    const filledCount = nums.filter(n => st.filled[n]).length;
    const answerKey = nums.map((n, i) => `${n} ${esc(ansList[i] || '?')}`).join(' · ');

    return `
      <section class="reading-part" id="part-cloze">
        <div class="part-head">
          <div>
            <h2>Part III · 选词填空 <span class="chip amber">10 题</span></h2>
            <div class="part-sub">从 A–O 中选词填入 ${nums[0] ?? 26}–${nums[nums.length - 1] ?? 35} 空，每词只用一次。先判断词性，再看搭配与逻辑。</div>
          </div>
        </div>
        <div class="passage-wrap">
          <div class="passage">${passageHtml}</div>
        </div>
        <div class="card mt-12">
          <div class="card-title" style="font-size:14.5px">${icon('book', 18)} 备选词库 <span class="chip ${filledCount === 10 ? 'green' : ''}">已填 ${filledCount}/10</span></div>
          <div class="bank-grid">
            ${bank.map(w => {
              const isUsed = used.has(w.letter);
              const isAns = locked && ansList.includes(w.letter);
              return `<button type="button" class="bank-item ${isUsed ? 'used' : ''} ${isAns ? 'ans-correct' : ''}" data-bank="${w.letter}" ${locked ? 'disabled' : ''}>
                <span class="bl">${w.letter}</span><span>${esc(w.word)}</span></button>`;
            }).join('')}
          </div>
          ${locked ? `<div class="answer-line">正确答案：<b>${answerKey}</b></div>` : `<p class="tiny faint mt-8">点空格子选中，再点词库里的词填入；点已填的空格可清空。填满后点“提交答案”。</p>`}
        </div>
        ${resultActions('cloze')}
      </section>`;
  }

  function renderMatching() {
    const st = states.matching;
    const locked = st.submitted;
    const m = exam.matching;
    const paras = m.paragraphs || [];
    const ansList = exam.answers?.matching || [];
    const letters = paras.map(p => p.letter);

    // 提交后：把错题涉及的正确答案所在段落在原文中高亮提示
    const hitLetters = new Set();
    if (locked) {
      m.statements.forEach((s, i) => {
        const sel = st.picked[s.num] || '';
        if (sel !== ansList[i] && isScorable(ansList[i])) hitLetters.add(ansList[i]);
      });
    }
    const answered = m.statements.filter(s => st.picked[s.num]).length;

    return `
      <section class="reading-part" id="part-matching">
        <div class="part-head">
          <div>
            <h2>Part II · 信息匹配 <span class="chip amber">10 题</span></h2>
            <div class="part-sub">${esc(m.title || '')} · 先读题干圈关键词，再回段落定位同义替换（段落 A–${esc(letters[letters.length - 1] || 'T')}）。</div>
          </div>
        </div>
        <div class="statement-list">
          ${m.statements.map((s, i) => {
            const sel = st.picked[s.num] || '';
            const ans = ansList[i];
            const ok = locked && isScorable(ans) && sel === ans;
            const bad = locked && (!isScorable(ans) || sel !== ans);
            return `<div class="statement-item ${ok ? 'correct' : ''} ${bad ? 'wrong' : ''}" data-st="${s.num}">
              <span class="q-num">${s.num}</span>
              <div style="flex:1;min-width:0">
                <div class="st-text">${esc(s.text)}</div>
                ${locked ? `<div class="st-after">${isScorable(ans)
                  ? (ok ? `✓ 正确：段落 ${esc(ans)}` : `正确答案：段落 <b>${esc(ans)}</b>${sel ? ` · 你选：段落 ${esc(sel)}` : ' · 未选'}`)
                  : '答案未收录'}</div>` : ''}
              </div>
              <div class="sel-wrap">
                <select class="select" data-select="matching" data-qnum="${s.num}" aria-label="第 ${s.num} 题所选段落" ${locked ? 'disabled' : ''}>
                  <option value="">${locked ? '—' : '选段落'}</option>
                  ${letters.map(l => `<option value="${l}" ${sel === l ? 'selected' : ''}>${l}</option>`).join('')}
                </select>
              </div>
            </div>`;
          }).join('')}
        </div>
        <div class="sec-head">
          <div><h2 style="font-size:16px">阅读原文</h2><div class="sec-sub">共 ${paras.length} 段 · 已作答 ${answered}/${m.statements.length} 题</div></div>
        </div>
        <div class="para-list">
          ${paras.map(p => {
            const hit = locked && hitLetters.has(p.letter);
            const isAns = locked && ansList.includes(p.letter);
            return `<div class="para-card ${hit ? 'hit' : ''}">
              <span class="para-letter">${esc(p.letter)}</span>${isAns ? ' <span class="chip green tiny">含正确答案</span>' : ''}
              <div class="para-text">${esc(p.text)}</div>
            </div>`;
          }).join('')}
        </div>
        ${locked ? `<div class="answer-line">正确答案：${m.statements.map((s, i) => `<b>${s.num}</b> ${esc(ansList[i] || '?')}`).join(' · ')}</div>` : ''}
        ${resultActions('matching')}
      </section>`;
  }

  function renderSectionC(idx) {
    const comp = idx === 1 ? 'sectionC1' : 'sectionC0';
    const st = states[comp];
    const locked = st.submitted;
    const sc = exam.sectionC?.[idx];
    if (!sc) return '<div class="empty"><p>本套没有第 ' + (idx + 1) + ' 篇仔细阅读。</p></div>';
    const ansList = exam.answers?.reading || [];
    const base = baseQNum();
    const paras = String(sc.text || '').split(/\n+/).filter(Boolean);
    return `
      <section class="reading-part" id="part-${comp}">
        <div class="part-head">
          <div>
            <h2>Part IV · 仔细阅读 · ${esc(sc.label || (idx === 1 ? 'Passage Two' : 'Passage One'))} <span class="chip amber">5 题</span></h2>
            <div class="part-sub">先读题干，回原文定位；注意转折、因果和观点句。建议 ${Math.round(LIMITS.sectionC / 60)} 分钟。</div>
          </div>
        </div>
        <div class="passage-wrap">
          ${paras.map(p => `<div class="passage"><p>${esc(p)}</p></div>`).join('')}
        </div>
        <div class="group-block">
          ${(sc.questions || []).map(q => {
            const sel = st.picked[q.num] || '';
            const ans = ansList[q.num - base] ?? null;
            const scorable = isScorable(ans);
            return `<div class="q-card">
              <div class="q-head">
                <span class="q-num">${q.num}</span>
                <div class="q-title">${esc(q.text)}</div>
              </div>
              <div class="options">
                ${(q.opts || []).map((opt, i) => {
                  const letter = String.fromCharCode(65 + i);
                  let cls = 'option';
                  if (!locked && sel === letter) cls += ' selected';
                  if (locked && scorable && letter === ans) cls += ' correct';
                  if (locked && sel === letter && !(scorable && letter === ans)) cls += scorable ? ' wrong' : ' selected';
                  if (locked && scorable && letter !== ans && sel !== letter) cls += ' dim';
                  return `<button type="button" class="${cls}" data-pick="${letter}" data-qnum="${q.num}" data-comp="${comp}" ${locked ? 'disabled' : ''}>
                    <span class="letter">${letter}</span><span>${esc(opt)}</span></button>`;
                }).join('')}
              </div>
              ${locked ? `<div class="answer-line">${!scorable ? '答案未收录' : sel === ans
                ? `<b style="color:var(--green)">✓ 回答正确（${esc(ans)}）</b>`
                : `正确答案：<b>${esc(ans)}</b>${sel ? ` · 你选：<b>${esc(sel)}</b>` : ' · 未作答'}`}</div>` : ''}
            </div>`;
          }).join('')}
        </div>
        ${resultActions(comp)}
      </section>`;
  }

  function allSummary() {
    if (part !== 'all') return '';
    const rows = [
      ['选词填空', states.cloze, 'cloze'],
      ['信息匹配', states.matching, 'matching'],
      ['仔细阅读一', states.sectionC0, 'sectionC0'],
      ['仔细阅读二', states.sectionC1, 'sectionC1'],
    ];
    const done = comps.every(c => states[c].submitted);
    const totalCorrect = rows.reduce((a, [, s]) => a + (s.result?.correct || 0), 0);
    const totalQ = rows.reduce((a, [, s]) => a + (s.result?.total || 0), 0);
    return `<div class="card mt-16">
      <div class="card-title">${icon('star', 19)} 整套阅读进度</div>
      <div class="kv mt-12">
        ${rows.map(([name, s]) => `<b>${name}</b><span>${s.submitted ? `${s.result.correct}/${s.result.total} 正确` : '未提交'}</span>`).join('')}
        <b>合计</b><span>${done ? `<b>${totalCorrect}/${totalQ} 正确（${totalQ ? Math.round(totalCorrect / totalQ * 100) : 0}%）</b>` : '完成全部四部分后汇总'}</span>
      </div>
      ${done ? `<div class="btn-row mt-12">
        <a class="btn primary sm" href="#/today">回到今日任务</a>
        <a class="btn soft sm" href="#/wrongbook">查看错题本</a>
      </div>` : ''}
    </div>`;
  }

  function chooser() {
    const cards = [
      ['cloze', '选词填空', '10 空 · 15 个备选词 · 建议 8 分钟', 'reading'],
      ['matching', '信息匹配', '10 题 · 段落 A–' + (exam.matching?.paragraphs?.slice(-1)[0]?.letter || 'T') + ' · 建议 12 分钟', 'reading'],
      ['sectionC0', '仔细阅读 · 第一篇', '5 题 · 建议 10 分钟', 'reading'],
      ['sectionC1', '仔细阅读 · 第二篇', '5 题 · 建议 10 分钟', 'reading'],
    ];
    return `
      <div class="card">
        <div class="card-title">${icon('reading', 19)} 选择要练的题型</div>
        <p class="card-sub">也可以直接做「整套阅读」，按 40 分钟限时完成 30 题。</p>
        <div class="action-grid">
          ${cards.map(([k, name, desc]) => `<a class="action-card" href="${linkFor(k === 'sectionC0' ? 'sectionC' : k === 'sectionC1' ? 'sectionC' : k, k === 'sectionC0' ? { p: 0 } : k === 'sectionC1' ? { p: 1 } : {})}">
            <span class="ac-icon k-reading">${icon('reading', 20)}</span>
            <strong>${esc(name)}</strong><span>${esc(desc)}</span>
          </a>`).join('')}
          <a class="action-card" href="${linkFor('all')}">
            <span class="ac-icon k-review">${icon('target', 20)}</span>
            <strong>整套阅读</strong><span>30 题 · 建议 40 分钟 · 一次练完</span>
          </a>
        </div>
      </div>`;
  }

  function paint() {
    if (!part) { body.innerHTML = chooser(); renderTimer(); return; }
    let html = '';
    if (part === 'cloze') html = renderCloze();
    else if (part === 'matching') html = renderMatching();
    else if (part === 'sectionC') html = renderSectionC(pIdx);
    else if (part === 'all') html = renderCloze() + renderMatching() + renderSectionC(0) + renderSectionC(1) + allSummary();
    body.innerHTML = html;
    // 标签完成标记
    const doneMap = { cloze: states.cloze.submitted, matching: states.matching.submitted };
    tabsEl.querySelectorAll('.seg-tab').forEach(el => {
      const href = el.getAttribute('href') || '';
      let done = false;
      if (href.includes('part=cloze')) done = doneMap.cloze;
      else if (href.includes('part=matching')) done = doneMap.matching;
      else if (href.includes('part=sectionC') && href.includes('p=0')) done = states.sectionC0.submitted;
      else if (href.includes('part=sectionC') && href.includes('p=1')) done = states.sectionC1.submitted;
      el.classList.toggle('done', done);
    });
    renderTimer();
  }

  // ------------------------------------------------------------------ 事件
  root.onclick = (e) => {
    // 计时
    if (e.target.closest('[data-act="timer-toggle"]')) {
      if (timer.running) pauseTimer(); else startTimer();
      return;
    }
    // 空格子
    const blankEl = e.target.closest('[data-blank]');
    if (blankEl) {
      const st = states.cloze;
      if (st.submitted) return;
      startTimer();
      const n = +blankEl.dataset.blank;
      if (st.filled[n]) {
        delete st.filled[n];
        st.active = n;
      } else {
        st.active = n;
      }
      paint();
      return;
    }
    // 词库
    const bankEl = e.target.closest('[data-bank]');
    if (bankEl) {
      const st = states.cloze;
      if (st.submitted) return;
      startTimer();
      const letter = bankEl.dataset.bank;
      const nums = clozeBlankNums();
      // 目标空：当前激活且为空，否则从激活位之后找第一个空，再从头找
      let target = null;
      if (st.active && !st.filled[st.active]) target = st.active;
      if (!target && st.active) {
        const i = nums.indexOf(st.active);
        target = nums.slice(i + 1).find(n => !st.filled[n]) ?? nums.find(n => !st.filled[n]) ?? null;
      }
      if (!target) target = nums.find(n => !st.filled[n]) ?? null;
      if (!target) {
        // 全满：替换当前激活的（或最后一空）
        target = st.active || nums[nums.length - 1];
      }
      // 该词已用在别的空 → 清掉原来那个空
      for (const n of Object.keys(st.filled)) {
        if (st.filled[n] === letter && +n !== target) delete st.filled[n];
      }
      st.filled[target] = letter;
      // 激活下一个空
      const ti = nums.indexOf(target);
      const nextEmpty = nums.slice(ti + 1).concat(nums.slice(0, ti)).find(n => !st.filled[n]);
      st.active = nextEmpty ?? null;
      paint();
      return;
    }
    // 仔细阅读选项
    const pickEl = e.target.closest('[data-pick]');
    if (pickEl) {
      const comp = pickEl.dataset.comp;
      const st = states[comp];
      if (!st || st.submitted) return;
      startTimer();
      const qnum = +pickEl.dataset.qnum;
      const letter = pickEl.dataset.pick;
      if (st.picked[qnum] === letter) delete st.picked[qnum];
      else st.picked[qnum] = letter;
      const card = pickEl.closest('.q-card');
      card.querySelectorAll('.option').forEach(o => o.classList.toggle('selected', st.picked[qnum] === o.dataset.pick));
      return;
    }
    const actEl = e.target.closest('[data-act]');
    if (!actEl) return;
    const act = actEl.dataset.act;
    if (act === 'submit') {
      submitComp(actEl.dataset.comp);
    } else if (act === 'redo') {
      redoComp(actEl.dataset.comp);
    }
  };

  root.onchange = (e) => {
    const sel = e.target.closest('[data-select]');
    if (!sel) return;
    const comp = sel.dataset.select;
    const st = states[comp];
    if (!st || st.submitted) return;
    startTimer();
    const qnum = +sel.dataset.qnum;
    if (sel.value) st.picked[qnum] = sel.value;
    else delete st.picked[qnum];
    // 更新“已作答”计数
    const counter = sel.closest('.reading-part')?.querySelector('.sec-sub');
    if (counter && comp === 'matching') {
      const n = Object.keys(st.picked).length;
      counter.textContent = `共 ${exam.matching.paragraphs.length} 段 · 已作答 ${n}/${exam.matching.statements.length} 题`;
    }
  };

  // 首次渲染：有题型则自动开始计时
  paint();
  if (part) startTimer();

  window.__cet6Cleanup = () => {
    clearInterval(timer.iv);
    timer.iv = null;
    timer.running = false;
  };
}
