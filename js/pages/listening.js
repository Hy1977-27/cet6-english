/**
 * 听力练习：分段/整段音频播放（倍速、拖动、连听）、逐组答题、判分、错题入本。
 * 路由：#/listening?exam=...&g=1|all&groups=1,2&task=&date=
 */
import { state, addWrong, addSession, completeLinkedTask, localDateStr } from '../store.js';
import {
  esc, icon, toast, getExam, audioUrl, flattenListening, isScorable, loadingHtml,
  errorHtml, refreshShell, resultBanner, sourceNote, explainHtml,
} from '../ui.js';

const SPEEDS = [0.75, 1, 1.25, 1.5];

export async function render(root, params) {
  refreshShell();
  const examId = params.get('exam') || '';
  const linkedTask = params.get('task');
  const linkedDate = params.get('date');

  root.innerHTML = loadingHtml('正在加载听力…');
  let exam;
  try {
    exam = await getExam(examId);
  } catch (err) {
    root.innerHTML = errorHtml(err);
    return;
  }

  const groups = flattenListening(exam);
  const meta = exam.listeningMeta || {};
  const hasAudio = Boolean(exam.audio && (exam.audio.mode === 'full' ? exam.audio.file : exam.audio.groups?.length));
  const isFull = exam.audio?.mode === 'full';

  const head = `
    <div class="page-head">
      <a class="back-link" href="#/paper?exam=${encodeURIComponent(exam.id)}">${icon('left', 14)} ${esc(exam.label || exam.id)}</a>
      <div class="eyebrow">LISTENING</div>
      <h1>听力练习</h1>
      <p class="sub">${esc(exam.label || '')} · 先做题再对答案；提交后错题自动进入错题本。</p>
    </div>`;

  // 没有听力题 / 没有音频
  if (!groups.length || !hasAudio) {
    const note = meta.note || (!groups.length
      ? '本套源卷未提供听力部分（多题多卷：听力内容同本场第 1 套），可直接练阅读与写译。'
      : '本套暂无听力音频。');
    root.innerHTML = `
      <div class="page">
        ${head}
        <div class="card">
          <div class="banner coral"><span class="b-icon">${icon('info', 17)}</span><span>${esc(note)}</span></div>
          <div class="btn-row mt-12">
            <a class="btn primary sm" href="#/reading?exam=${encodeURIComponent(exam.id)}&part=all">去做本套阅读</a>
            <a class="btn soft sm" href="#/writing?exam=${encodeURIComponent(exam.id)}">写作训练</a>
            <a class="btn ghost sm" href="#/translation?exam=${encodeURIComponent(exam.id)}">翻译训练</a>
          </div>
        </div>
        ${sourceNote()}
      </div>`;
    return;
  }

  // 选择要练的组
  const allIdx = groups.map(g => g.index);
  const gParam = params.get('g');
  let wantIdx;
  if (gParam === 'all') wantIdx = allIdx;
  else if (params.get('groups')) wantIdx = params.get('groups').split(',').map(x => parseInt(x, 10)).filter(Boolean);
  else wantIdx = [parseInt(gParam || '1', 10) || 1];
  wantIdx = [...new Set(wantIdx)].filter(i => allIdx.includes(i)).sort((a, b) => a - b);
  if (!wantIdx.length) wantIdx = [1];
  const selected = wantIdx.map(i => groups[i - 1]);

  // 音频轨道
  const audioSegs = (exam.audio.groups || []).slice().sort((a, b) => a.qlo - b.qlo);
  const tracks = isFull
    ? [{ file: exam.audio.file, duration: exam.audio.duration || exam.audio.sourceDuration || 0, qlo: 1, qhi: 25 }]
    : selected.map(g => {
        const seg = audioSegs.find(s => s.qlo === g.qlo);
        return seg ? { file: seg.file, duration: seg.duration || 0, qlo: seg.qlo, qhi: seg.qhi } : null;
      }).filter(Boolean);

  // 运行状态
  const answers = {};            // qnum -> letter
  const submitted = new Set();   // group.index
  const results = {};            // group.index -> {correct,total,scorable}
  let viewG = 0;                 // selected 里的组下标
  let track = 0;                 // 轨道下标
  let speed = 1;
  let playing = false;
  let raf = null;

  const audio = new Audio();
  audio.preload = 'metadata';
  audio.setAttribute('playsinline', '');

  const banners = [];
  if (meta.note) banners.push(`<div class="banner teal"><span class="b-icon">${icon('info', 17)}</span><span>${esc(meta.note)}</span></div>`);
  if (exam.audio.mode === 'full') {
    banners.push(`<div class="banner"><span class="b-icon">${icon('info', 17)}</span><span>本套为整段音频（无考场式停顿）：可以边听边暂停，或拖动进度条回听定位。</span></div>`);
  }

  root.innerHTML = `
    <div class="page">
      ${head}
      <div class="toolbar">
        <div class="seg-tabs" id="l-tabs"></div>
      </div>
      ${banners.length ? `<div class="today-banners" style="margin:0 0 10px">${banners.join('')}</div>` : ''}
      <div class="audio-box">
        <div class="audio-head">
          <span class="audio-title" id="audio-title">准备播放</span>
          <div class="speed-group" id="speed-group" role="group" aria-label="播放速度">
            ${SPEEDS.map(s => `<button type="button" data-speed="${s}" class="${s === 1 ? 'active' : ''}">${s}x</button>`).join('')}
          </div>
        </div>
        <div class="audio-main">
          <button class="play-btn" type="button" id="play-btn" aria-label="播放">${icon('play', 19)}</button>
          <div class="audio-mid">
            <input class="audio-range" type="range" id="seek" min="0" max="100" step="0.1" value="0" aria-label="播放进度">
            <div class="audio-time"><span id="t-cur">00:00</span><span id="t-dur">00:00</span></div>
          </div>
        </div>
        <div class="audio-tip" id="audio-tip"></div>
      </div>
      <div id="listen-body"></div>
      ${sourceNote()}
    </div>`;

  const $ = id => root.querySelector('#' + id);
  const body = $('listen-body');
  const tabsEl = $('l-tabs');

  const currentFile = () => tracks[isFull ? 0 : Math.min(track, tracks.length - 1)];
  const playerLabel = () => {
    const g = selected[viewG];
    if (!g) return '';
    if (isFull) return `整段音频 · 当前：第 ${g.index} 组（第 ${g.qlo}–${g.qhi} 题）`;
    const t = tracks[track];
    return `第 ${track + 1}/${tracks.length} 段 · 第 ${g.index} 组（第 ${g.qlo}–${g.qhi} 题）`;
  };
  const dur = () => {
    const d = audio.duration;
    if (Number.isFinite(d) && d > 0) return d;
    const t = currentFile();
    return t?.duration || 0;
  };

  function updateTimes() {
    const cur = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
    const total = dur();
    $('t-cur').textContent = fmtClock(cur);
    $('t-dur').textContent = fmtClock(total);
    const seek = $('seek');
    if (seek && total > 0) seek.value = String(Math.min(total, cur));
    if (seek) seek.max = String(total || 100);
  }

  function updatePlayIcon() {
    const btn = $('play-btn');
    if (btn) {
      btn.innerHTML = playing ? icon('pause', 19) : icon('play', 19);
      btn.setAttribute('aria-label', playing ? '暂停' : '播放');
    }
    const tip = $('audio-tip');
    if (tip) {
      tip.textContent = playing
        ? (isFull ? '正在播放整段音频，可拖动进度条定位任意小节。' : '播放中：听完一段会自动接着播放下一段。')
        : (audio.currentTime > 0.2 ? '已暂停，点播放继续。' : '点播放开始；可切换倍速（0.75x 适合精听）。');
    }
  }

  function loadTrack(autoplay = false) {
    const t = currentFile();
    if (!t) return;
    audio.src = audioUrl(t.file);
    audio.playbackRate = speed;
    audio.load();
    updateTimes();
    updatePlayerUI();
    if (autoplay) {
      audio.play().then(() => { playing = true; updatePlayIcon(); }).catch(() => {
        playing = false; updatePlayIcon();
        toast('浏览器阻止了自动播放，请再点一下播放按钮');
      });
    }
  }

  function updatePlayerUI() {
    const title = $('audio-title');
    if (title) title.textContent = playerLabel();
    $('t-dur').textContent = fmtClock(dur());
    const tip = $('audio-tip');
    if (tip && !playing) {
      tip.textContent = isFull
        ? '整段音频约 21 分钟：可暂停、拖动进度条回听。'
        : (tracks.length > 1 ? '共 ' + tracks.length + ' 段，播完自动接下一段；也可点上方标签切换。' : '点播放开始；可切换倍速（0.75x 适合精听）。');
    }
    updateTimes();
  }

  function paintTabs() {
    tabsEl.innerHTML = selected.map((g, i) => {
      const done = submitted.has(g.index);
      const res = results[g.index];
      return `<button type="button" class="seg-tab ${i === viewG ? 'active' : ''} ${done ? 'done' : ''}" data-gtab="${i}">
        第 ${g.index} 组<small>第 ${g.qlo}–${g.qhi} 题${done && res ? ` · ${res.total ? res.correct + '/' + res.total : '已自测'}` : ''}</small>
      </button>`;
    }).join('');
  }

  function paintBody() {
    const g = selected[viewG];
    const isSubmitted = submitted.has(g.index);
    const ansList = exam.answers?.listening || [];
    paintTabs();
    body.innerHTML = `
      <div class="group-block" id="group-block">
        <div class="group-head">
          <h3>第 ${g.index} 组 <span class="chip blue">${esc(g.sectionName || '')}</span> <span class="muted small">第 ${g.qlo}–${g.qhi} 题</span></h3>
        </div>
        ${g.questions.map(q => {
          const sel = answers[q.num] || '';
          const ans = ansList[q.num - 1] ?? null;
          const scorable = isScorable(ans);
          const locked = isSubmitted;
          return `<div class="q-card" data-qcard="${q.num}">
            <div class="q-head">
              <span class="q-num">${q.num}</span>
              <div class="q-title">第 ${q.num} 题 · 听音频选择最佳答案</div>
            </div>
            ${optionsHtml(q, sel, ans, locked)}
            ${locked ? `<div class="answer-line">${
              scorable
                ? (sel === ans
                  ? `<b style="color:var(--green)">✓ 回答正确（${esc(ans)}）</b>`
                  : `正确答案：<b>${esc(ans)}</b>${sel ? ` · 你选：<b>${esc(sel)}</b>` : ' · 未作答'}`)
                : `答案未收录，可回听自测${sel ? `（你选了 ${esc(sel)}）` : ''}`
            }</div>` : ''}
            ${locked ? explainHtml(q, ans, sel) : ''}
          </div>`;
        }).join('')}
        ${isSubmitted ? `
          ${resultBanner(results[g.index]?.correct || 0, results[g.index]?.total || 0)}
          ${g.transcript ? `<details class="transcript-box">
            <summary>${icon('book', 16)} 查看本组听力原文</summary>
            <div class="transcript-text">${esc(g.transcript)}</div>
          </details>` : ''}
          <div class="btn-row mt-12">
            ${viewG + 1 < selected.length ? `<button class="btn primary sm" type="button" data-act="next-group">下一组 ${icon('right', 14)}</button>` : ''}
            <button class="btn ghost sm" type="button" data-act="redo">重做本组</button>
            <a class="btn ghost sm" href="#/wrongbook">查看错题本</a>
          </div>` : `
          <div class="btn-row mt-12">
            <button class="btn primary" type="button" data-act="submit">提交本组答案</button>
            ${selected.length > 1 && viewG + 1 < selected.length ? `<button class="btn ghost sm" type="button" data-act="next-group">下一组</button>` : ''}
          </div>`}
        ${selected.length === 1 && g.qlo > 1 ? `<p class="tiny faint mt-8">想练别组？回到试卷页选择，或用上方标签切换。</p>` : ''}
      </div>
      ${selected.every(x => submitted.has(x.index)) ? completionBox() : ''}`;
  }

  function completionBox() {
    const resList = selected.map(g => results[g.index] || { correct: 0, total: 0 });
    const c = resList.reduce((a, r) => a + r.correct, 0);
    const t = resList.reduce((a, r) => a + r.total, 0);
    return `<div class="card mt-16">
      <div class="card-title">${icon('star', 19)} 本次听力完成</div>
      <p class="card-sub">${t
        ? `合计 ${c} / ${t} 正确（${Math.round(c / t * 100)}%）。错题已收进错题本，记得回听错题原文。`
        : '已完成听音自测（本组答案暂未收录，不计分、不入错题本）。'}</p>
      <div class="btn-row mt-12">
        <a class="btn primary sm" href="#/today">回到今日任务</a>
        <a class="btn soft sm" href="#/wrongbook">查看错题本</a>
      </div>
    </div>`;
  }

  function optionsHtml(q, sel, ans, locked) {
    const scorable = isScorable(ans);
    return `<div class="options">${(q.opts || []).map((opt, i) => {
      const letter = String.fromCharCode(65 + i);
      let cls = 'option';
      if (!locked && sel === letter) cls += ' selected';
      if (locked && scorable && letter === ans) cls += ' correct';
      if (locked && sel === letter && !(scorable && letter === ans)) cls += scorable ? ' wrong' : ' selected';
      if (locked && scorable && letter !== ans && sel !== letter) cls += ' dim';
      return `<button type="button" class="${cls}" data-pick="${letter}" data-qnum="${q.num}" ${locked ? 'disabled' : ''}>
        <span class="letter">${letter}</span><span>${esc(opt)}</span>
      </button>`;
    }).join('')}</div>`;
  }

  function submitGroup() {
    const g = selected[viewG];
    const ansList = exam.answers?.listening || [];
    let correct = 0, total = 0;
    for (const q of g.questions) {
      const sel = answers[q.num] || null;
      const ans = ansList[q.num - 1] ?? null;
      if (!isScorable(ans)) continue;
      total++;
      if (sel === ans) {
        correct++;
      } else {
        addWrong({
          id: `L|${exam.id}|${q.num}`,
          kind: 'listening',
          examId: exam.id,
          examLabel: exam.label || exam.id,
          qnum: q.num,
          question: `听力 第 ${q.num} 题（${g.sectionName || '听力'} · 第 ${g.index} 组）`,
          context: '',
          opts: q.opts || [],
          chosen: sel || '',
          answer: ans,
          explain: q.explain || null,
          date: localDateStr(),
        });
      }
    }
    submitted.add(g.index);
    results[g.index] = { correct, total, scorable: total };
    if (total > 0) {
      addSession({
        kind: 'listening', correct, total, exam: exam.id,
        title: `听力 · ${exam.short || exam.label || exam.id} 第 ${g.index} 组（${g.qlo}–${g.qhi} 题）`,
      });
    }
    if (linkedTask && linkedDate && selected.every(x => submitted.has(x.index))) {
      const res = completeLinkedTask(linkedTask, linkedDate);
      if (res) toast('已自动完成今日听力任务 ✓', 'success');
    } else if (total > 0) {
      toast(`本组 ${correct}/${total} 正确`, correct / total >= 0.6 ? 'success' : '');
    } else {
      toast('本组答案未收录，已完成听音自测');
    }
    // 平滑滚动到本组开头
    paintBody();
    const block = root.querySelector('#group-block');
    if (block) block.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // ---------- 事件 ----------
  root.onclick = async (e) => {
    // 播放/暂停
    if (e.target.closest('#play-btn')) {
      if (audio.paused) {
        try {
          await audio.play();
          playing = true;
        } catch (err) {
          playing = false;
          toast('播放失败：请检查网络或再点一次播放');
        }
      } else {
        audio.pause();
        playing = false;
      }
      updatePlayIcon();
      return;
    }
    // 倍速
    const sp = e.target.closest('[data-speed]');
    if (sp) {
      speed = parseFloat(sp.dataset.speed) || 1;
      audio.playbackRate = speed;
      root.querySelectorAll('#speed-group button').forEach(b => b.classList.toggle('active', parseFloat(b.dataset.speed) === speed));
      return;
    }
    // 组标签
    const tab = e.target.closest('[data-gtab]');
    if (tab) {
      const i = parseInt(tab.dataset.gtab, 10);
      if (i === viewG) return;
      viewG = i;
      if (!isFull) {
        const wasPlaying = !audio.paused;
        track = Math.min(i, tracks.length - 1);
        loadTrack(wasPlaying);
      }
      updatePlayerUI();
      paintBody();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    // 选项
    const pick = e.target.closest('[data-pick]');
    if (pick) {
      const qnum = parseInt(pick.dataset.qnum, 10);
      const g = selected[viewG];
      if (submitted.has(g.index)) return;
      answers[qnum] = pick.dataset.pick;
      const card = pick.closest('.q-card');
      card.querySelectorAll('.option').forEach(o => o.classList.toggle('selected', o.dataset.pick === pick.dataset.pick));
      return;
    }
    const act = e.target.closest('[data-act]');
    if (!act) return;
    const a = act.dataset.act;
    if (a === 'submit') {
      submitGroup();
    } else if (a === 'next-group') {
      if (viewG + 1 < selected.length) {
        viewG++;
        if (!isFull) {
          const wasPlaying = !audio.paused;
          track = Math.min(viewG, tracks.length - 1);
          loadTrack(wasPlaying);
        }
        updatePlayerUI();
        paintBody();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } else if (a === 'redo') {
      const g = selected[viewG];
      g.questions.forEach(q => { delete answers[q.num]; });
      submitted.delete(g.index);
      delete results[g.index];
      paintBody();
    }
  };

  root.oninput = (e) => {
    if (e.target.id === 'seek') {
      const v = parseFloat(e.target.value) || 0;
      if (dur() > 0) {
        try { audio.currentTime = Math.min(v, dur() - 0.05); } catch (_) { /* ignore */ }
        $('t-cur').textContent = fmtClock(audio.currentTime);
      }
    }
  };

  audio.addEventListener('loadedmetadata', () => { updateTimes(); updatePlayerUI(); });
  audio.addEventListener('timeupdate', () => {
    if (!audio.paused) updateTimes();
  });
  audio.addEventListener('play', () => { playing = true; updatePlayIcon(); });
  audio.addEventListener('pause', () => { playing = false; updatePlayIcon(); });
  audio.addEventListener('ended', () => {
    if (!isFull && track + 1 < tracks.length) {
      track++;
      viewG = Math.min(track, selected.length - 1);
      loadTrack(true);
      paintBody();
    } else {
      playing = false;
      updatePlayIcon();
      toast('音频播放结束');
    }
  });
  audio.addEventListener('error', () => {
    playing = false;
    updatePlayIcon();
    toast('音频加载失败：请检查网络后重试');
  });

  // 首次渲染
  loadTrack(false);
  paintBody();

  window.__cet6Cleanup = () => {
    try {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    } catch (_) { /* ignore */ }
    if (raf) cancelAnimationFrame(raf);
  };
}

function fmtClock(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
