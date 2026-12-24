/**
 * 背单词：SRS 间隔重复 + 发音 + 词表浏览。
 * 路由：#/vocab?src=cet6|cet4&n=20&mode=daily|review&task=&date=
 */
import { state, localDateStr, gradeWord, vocabStats, buildVocabQueue, addSession, completeLinkedTask, isMastered } from '../store.js';
import { esc, icon, toast, getWords, refreshShell, sourceNote } from '../ui.js';
import { renderStory } from './vocab_story.js';

const SRC_LABEL = { cet6: '六级核心词', cet4: '四级核心词' };

let speakVoice = null;
let speakAudio = null;

// 单词发音用仓库内 mp3（audio/words/<小写单词>.mp3），所有浏览器/系统都能播；
// 仅在音频不可用时才回退到浏览器朗读（部分 WebView 不支持）。
function wordAudioUrl(text) {
  const w = String(text || '').trim().toLowerCase();
  return /^[a-z][a-z-]*$/.test(w) ? './audio/words/' + w + '.mp3' : '';
}

function speakFallback(text, silent) {
  try {
    if (!('speechSynthesis' in window)) {
      if (!silent) toast('发音音频加载失败，请检查网络或稍后重试');
      return;
    }
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(String(text));
    u.lang = 'en-US';
    u.rate = 0.9;
    if (!speakVoice) {
      const voices = window.speechSynthesis.getVoices() || [];
      speakVoice = voices.find(v => /^en[-_]US/i.test(v.lang)) || voices.find(v => /^en/i.test(v.lang)) || null;
    }
    if (speakVoice) u.voice = speakVoice;
    window.speechSynthesis.speak(u);
  } catch (e) {
    if (!silent) toast('朗读失败：' + (e?.message || e));
  }
}

function speak(text, opts) {
  const silent = Boolean(opts && opts.silent);
  const url = wordAudioUrl(text);
  if (!url) { speakFallback(text, silent); return; }
  try {
    try { if ('speechSynthesis' in window) window.speechSynthesis.cancel(); } catch (_) { /* ignore */ }
    if (speakAudio) speakAudio.pause();
    speakAudio = new Audio(url);
    speakAudio.preload = 'auto';
    const p = speakAudio.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => { speakFallback(text, silent); });
    }
  } catch (e) {
    speakFallback(text, silent);
  }
}

function phoneticButtons(w) {
  const out = [];
  if (w.p) out.push(`<button type="button" class="phonetic-btn" data-speak="${esc(w.w)}" title="点击朗读">${icon('volume', 14)} /${esc(w.p)}/</button>`);
  if (w.uk && w.uk !== w.p) out.push(`<button type="button" class="phonetic-btn" data-speak="${esc(w.w)}" title="英式发音">英 /${esc(w.uk)}/</button>`);
  if (!out.length) out.push(`<button type="button" class="phonetic-btn" data-speak="${esc(w.w)}">${icon('volume', 14)} 听发音</button>`);
  return out.join('');
}

function topStats(src, words, today) {
  const st = vocabStats(src, words.length, today);
  return `
    <div class="vocab-top">
      <div class="vocab-stat"><strong>${st.seen}<small class="muted tiny"> / ${st.total}</small></strong><span>已学（新词 ${st.newCount}）</span></div>
      <div class="vocab-stat accent"><strong>${st.due}</strong><span>今日到期</span></div>
      <div class="vocab-stat"><strong>${st.mastered}</strong><span>已掌握（间隔≥21天）</span></div>
    </div>`;
}

function modeTabs(src, active) {
  return `
    <div class="pills">
      <a class="pill ${src === 'cet6' ? 'active' : ''}" href="#/vocab?src=cet6">六级核心词 <span class="n">2345</span></a>
      <a class="pill ${src === 'cet4' ? 'active' : ''}" href="#/vocab?src=cet4">四级核心词 <span class="n">2607</span></a>
    </div>`;
}

export async function render(root, params) {
  refreshShell();
  const src = params.get('src') === 'cet4' ? 'cet4' : 'cet6';
  const mode = params.get('mode') || '';
  // 六级核心词 · 每日任务 → 故事模式（读故事 / 挖空 / 听写 / 跟读）
  if (src === 'cet6' && mode === 'daily') {
    await renderStory(root, params);
    return;
  }
  const today = localDateStr();
  const words = await getWords(src);
  const linkedTask = params.get('task');
  const linkedDate = params.get('date');
  const nNew = Math.max(1, Math.min(100, parseInt(params.get('n') || '20', 10) || 20));

  // 本轮学习状态（仅内存；成绩在完成时写入本地存储）
  let run = null; // {queue, idx, revealed, stats:{known,fuzzy,forgot}, mode, startedAt}
  let listLimit = 80;
  let search = '';

  const rootHtml = () => `
    <div class="page">
      <div class="page-head">
        <div class="eyebrow">VOCABULARY</div>
        <h1>背单词</h1>
        <p class="sub">先回忆，再翻面。认识就拉开间隔，模糊明天再见，忘记今天多复习一遍。</p>
      </div>
      ${modeTabs(src)}
      <div class="mt-12" id="vocab-stats">${topStats(src, words, today)}</div>
      <div id="vocab-stage"></div>
      ${sourceNote()}
    </div>`;

  const stage = () => root.querySelector('#vocab-stage');
  const paintStats = () => {
    const box = root.querySelector('#vocab-stats');
    if (box) box.innerHTML = topStats(src, words, today);
  };

  // ---------- 开始页 ----------
  function renderStart() {
    listLimit = Math.max(listLimit, 80);
    stage().innerHTML = `
      <div class="vocab-stage">
        <div class="vocab-finish">
          <h3 style="margin-bottom:4px">${SRC_LABEL[src]}</h3>
          <p>${src === 'cet6'
            ? (linkedTask ? `今日任务：故事学新词 ${nNew} 个 + 到期复习` : '先读今日故事，再快速复习到期词')
            : (linkedTask ? `今日任务：新词 ${nNew} 个 + 到期复习` : '选一种节奏开始')}</p>
          <div class="finish-stats">
            <div><b>${vocabStats(src, words.length, today).due}</b><span>到期复习</span></div>
            <div><b>${nNew}</b><span>今日新词</span></div>
            <div><b>${words.length}</b><span>词库总量</span></div>
          </div>
          <div class="btn-row" style="justify-content:center">
            ${src === 'cet6'
              ? `<a class="btn primary" href="#/vocab?src=cet6&mode=daily&n=${nNew}${linkedTask ? `&task=${encodeURIComponent(linkedTask)}&date=${encodeURIComponent(linkedDate || today)}` : ''}">📖 开始今日故事</a>
                 <button class="btn soft" type="button" data-act="start-review">快速复习到期</button>
                 <button class="btn ghost" type="button" data-act="show-list">浏览词表</button>`
              : `<button class="btn primary" type="button" data-act="start-daily" data-n="${nNew}">开始今日单词</button>
                 <button class="btn soft" type="button" data-act="start-review">只复习到期</button>
                 <button class="btn ghost" type="button" data-act="show-list">浏览词表</button>`}
          </div>
          <div class="muted-box mt-16" style="text-align:left">
            <b>怎么复习？</b><br>
            · <b>认识</b>：下次复习间隔 1 → 3 → 8 → 20 → 50 天；间隔到 21 天记为“已掌握”。<br>
            · <b>模糊</b>：明天再见。<br>
            · <b>忘记</b>：本轮稍后再出现一次，并重新排期。
          </div>
        </div>
      </div>`;
  }

  // ---------- 卡片 ----------
  function startRun(runMode, n) {
    const queue = buildVocabQueue(src, words, n, runMode, today);
    if (!queue.length) {
      toast('词库加载为空');
      return;
    }
    run = { queue, idx: 0, revealed: false, mode: runMode, stats: { known: 0, fuzzy: 0, forgot: 0 }, again: [], againSet: new Set(), startedAt: Date.now() };
    renderCard();
  }

  function renderCard() {
    if (!run) return;
    const item = run.queue[run.idx];
    const rec = state.vocab[`${src}|${item.w.toLowerCase()}`];
    const isReview = Boolean(rec && rec.seen > 0);
    const pct = Math.round(run.idx / run.queue.length * 100);
    const st = run.stats;
    const meaning = String(item.t || '').trim();
    stage().innerHTML = `
      <div class="vocab-stage">
        <div class="vocab-progress-row">
          <span>${run.idx + 1} / ${run.queue.length} · ${isReview ? '复习' : '新词'}</span>
          <span>认识 ${st.known} · 模糊 ${st.fuzzy} · 忘记 ${st.forgot}</span>
        </div>
        <div class="vocab-progress"><i style="width:${pct}%"></i></div>
        <div class="word-area">
          <span class="word-badge ${isReview ? 'old' : ''}">${isReview ? `复习 · 已见 ${rec.seen} 次` : '新词'}</span>
          <div class="word-big">${esc(item.w)}</div>
          <div class="word-phonetic">${phoneticButtons(item)}</div>
          ${!run.revealed ? `
            <p class="word-hint">先在脑子里回忆它的意思</p>
            <div class="word-meaning">
              <div class="word-actions">
                <button class="reveal-btn" type="button" data-act="reveal">翻面看释义</button>
              </div>
            </div>` : `
            <div class="word-meaning">
              <div class="pos-line">${esc(meaning)}</div>
              <div class="answer-row">
                <button class="answer-btn forgot" type="button" data-act="grade" data-q="forgot">忘记<small>本轮再背一次</small></button>
                <button class="answer-btn fuzzy" type="button" data-act="grade" data-q="fuzzy">模糊<small>明天再见</small></button>
                <button class="answer-btn known" type="button" data-act="grade" data-q="known">认识<small>拉长间隔</small></button>
              </div>
            </div>`}
        </div>
        <div class="btn-row" style="justify-content:center">
          ${run.idx > 0 ? `<button class="link-btn small" type="button" data-act="end-run">提前结束本轮</button>` : ''}
        </div>
      </div>`;
    // 自动朗读一次（首次自动播放被浏览器拦截时不弹提示，点音标按钮即可播）
    speak(item.w, { silent: true });
  }

  function grade(q) {
    if (!run) return;
    const item = run.queue[run.idx];
    gradeWord(src, item.w, q, today);
    run.stats[q] += 1;
    if (q === 'forgot' && run.again.length < 30 && !run.againSet.has(item.w)) {
      run.againSet.add(item.w);
      run.again.push(item);
    }
    run.idx += 1;
    run.revealed = false;
    if (run.idx >= run.queue.length) {
      if (run.again.length && run.stats.forgot > 0 && !run._againDone) {
        // 忘记的词本轮最后再出现一次（不重复计入“忘记”次数）
        run._againDone = true;
        run.queue = run.queue.concat(run.again);
      }
      if (run.idx >= run.queue.length) {
        finishRun();
        return;
      }
    }
    renderCard();
  }

  function finishRun() {
    if (!run) return;
    const total = run.stats.known + run.stats.fuzzy + run.stats.forgot;
    const finished = run;
    run = null;
    if (total > 0) {
      addSession({
        kind: 'vocab', correct: finished.stats.known, total, src,
        title: `${SRC_LABEL[src]} · 认识 ${finished.stats.known}/${total}`,
        exam: null, minutes: Math.max(1, Math.round((Date.now() - finished.startedAt) / 60000)),
      });
    }
    if (linkedTask && linkedDate) {
      const res = completeLinkedTask(linkedTask, linkedDate);
      if (res) toast('已自动完成今日背单词任务 ✓', 'success');
    }
    paintStats();
    stage().innerHTML = `
      <div class="vocab-stage">
        <div class="vocab-finish">
          <div class="finish-ring">${icon('check', 34, 2.4)}</div>
          <h3>本轮完成</h3>
          <p>${SRC_LABEL[src]} · 共 ${total} 个</p>
          <div class="finish-stats">
            <div><b>${finished.stats.known}</b><span>认识</span></div>
            <div><b>${finished.stats.fuzzy}</b><span>模糊</span></div>
            <div><b>${finished.stats.forgot}</b><span>忘记</span></div>
          </div>
          <div class="btn-row" style="justify-content:center">
            <button class="btn primary" type="button" data-act="start-review">复习到期词</button>
            <button class="btn soft" type="button" data-act="start-daily" data-n="${nNew}">再背 ${nNew} 个新词</button>
            <a class="btn ghost" href="#/today">回到今日</a>
          </div>
        </div>
      </div>`;
  }

  // ---------- 词表 ----------
  function filteredWords() {
    const kw = search.trim().toLowerCase();
    if (!kw) return words;
    return words.filter(w => w.w.toLowerCase().includes(kw) || String(w.t || '').toLowerCase().includes(kw));
  }

  function renderList() {
    const all = filteredWords();
    const shown = all.slice(0, listLimit);
    stage().innerHTML = `
      <div class="wordlist-tools">
        <input class="input" id="vocab-search" type="search" placeholder="搜索单词或释义，如 cancel / 取消" value="${esc(search)}" autocomplete="off">
        <button class="btn ghost sm" type="button" data-act="hide-list">返回卡片</button>
      </div>
      <div class="card" style="padding:6px 14px">
        ${shown.length ? shown.map(w => {
          const rec = state.vocab[`${src}|${w.w.toLowerCase()}`];
          const seen = rec && rec.seen > 0;
          const mastered = isMastered(rec);
          return `<div class="wl-item">
            <div class="wl-main">
              <div><span class="wl-word">${esc(w.w)}</span>${w.p ? `<span class="wl-phon">/${esc(w.p)}/</span>` : ''}
                ${mastered ? '<span class="chip green tiny">已掌握</span>' : seen ? '<span class="chip amber tiny">复习中</span>' : ''}
              </div>
              <div class="wl-trans">${esc(w.t || '')}</div>
            </div>
            <button class="wl-say" type="button" data-speak="${esc(w.w)}" aria-label="朗读 ${esc(w.w)}">${icon('volume', 16)}</button>
          </div>`;
        }).join('') : '<div class="empty"><p>没有找到匹配的单词，换个关键词试试。</p></div>'}
      </div>
      ${all.length > shown.length
        ? `<div class="btn-row mt-12" style="justify-content:center"><button class="btn soft sm" type="button" data-act="more-list">再显示 80 个（还有 ${all.length - shown.length} 个）</button></div>`
        : `<p class="tiny faint center mt-12">共 ${all.length} 个单词</p>`}`;
  }

  // ---------- 事件 ----------
  root.innerHTML = rootHtml();
  root.onclick = (e) => {
    const sp = e.target.closest('[data-speak]');
    if (sp) { speak(sp.dataset.speak); return; }

    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    switch (act) {
      case 'start-daily': startRun('daily', parseInt(el.dataset.n || nNew, 10)); break;
      case 'start-review': startRun('review', 10); break;
      case 'show-list': listLimit = 80; renderList(); break;
      case 'hide-list': run ? renderCard() : renderStart(); break;
      case 'more-list': listLimit += 80; renderList(); break;
      case 'reveal':
        if (run) { run.revealed = true; renderCard(); }
        break;
      case 'grade': grade(el.dataset.q); break;
      case 'end-run':
        if (run && run.idx > 0) finishRun();
        break;
    }
  };
  root.oninput = (e) => {
    if (e.target.id === 'vocab-search') {
      search = e.target.value || '';
      listLimit = 80;
      const pos = e.target.selectionStart;
      renderList();
      const box = root.querySelector('#vocab-search');
      if (box) { box.focus(); try { box.setSelectionRange(pos, pos); } catch (_) { /* ignore */ } }
    }
  };

  // 首次进入
  if (!mode) {
    renderStart();
  } else {
    startRun(mode === 'review' ? 'review' : 'daily', nNew);
  }

  window.__cet6Cleanup = () => {
    try { if (speakAudio) speakAudio.pause(); if ('speechSynthesis' in window) window.speechSynthesis.cancel(); } catch (_) { /* ignore */ }
  };
}
