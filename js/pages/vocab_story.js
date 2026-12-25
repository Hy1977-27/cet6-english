/**
 * 背单词 · 故事模式（六级核心词）
 * 流程：读故事 → 挖空填词 → 听写（听整句只写目标词）→ 跟读（录音回放自评）→ 写入 SRS
 * 数据：data/stories.json；音频：audio/stories/<id>_<nn>.mp3；单词发音：audio/words/<word>.mp3
 */
import {
  localDateStr, gradeWord, addSession, completeLinkedTask, markStoryDone, isStoryDone, storyDoneCount,
} from '../store.js';
import {
  esc, icon, toast, getWords, getStories, audioUrl, refreshShell, sourceNote,
} from '../ui.js';

const STEPS = ['读故事', '挖空填词', '听写', '跟读'];

function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function fmtClock(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export async function renderStory(root, params) {
  refreshShell();
  const today = localDateStr();
  const linkedTask = params.get('task');
  const linkedDate = params.get('date');

  root.innerHTML = `<div class="page"><div class="loading"><span class="spinner"></span>正在加载故事…</div></div>`;
  let db;
  let words;
  try {
    [db, words] = await Promise.all([getStories(), getWords('cet6')]);
  } catch (err) {
    root.innerHTML = `<div class="page"><div class="error-box"><strong>故事加载失败</strong><br>${esc(err?.message || err)}</div>
      <div class="btn-row mt-12"><a class="btn ghost" href="#/today">返回今日</a></div></div>`;
    return;
  }
  const stories = (db && Array.isArray(db.stories)) ? db.stories.slice().sort((a, b) => a.id.localeCompare(b.id)) : [];
  if (!stories.length) {
    root.innerHTML = `<div class="page"><div class="empty"><h3>故事还没生成</h3><p>稍后再来看看。</p></div></div>`;
    return;
  }
  const wordMap = new Map(words.map(w => [w.w.toLowerCase(), w]));

  const wantId = params.get('story');
  let story = wantId ? stories.find(s => s.id === wantId) : null;
  if (!story) story = stories.find(s => !isStoryDone(s.id)) || null;
  if (!story) {
    const dueLink = `<a class="btn primary sm" href="#/vocab?src=cet6&mode=review">去快速复习到期词</a><a class="btn ghost sm" href="#/today">回到今日</a>`;
    root.innerHTML = `<div class="page"><div class="empty"><div class="empty-icon">${icon('check', 28)}</div>
      <h3>全部 ${stories.length} 篇故事都学完了</h3><p>接下来用快速复习和真题保持手感。</p><div class="btn-row" style="justify-content:center">${dueLink}</div></div></div>`;
    return;
  }

  const storyNo = stories.findIndex(s => s.id === story.id) + 1;
  const nextStory = stories.find(s => s.id > story.id && !isStoryDone(s.id)) || null;
  const sWords = story.words.slice();
  const wordReSrc = '\\b(' + sWords.slice().sort((a, b) => b.length - a.length).map(escapeRe).join('|') + ')\\b';
  const startedAt = Date.now();

  // ---------- 页面状态 ----------
  let step = 0;            // 0 读故事 1 挖空 2 听写 3 跟读 4 完成
  let maxStep = 0;
  let finished = false;
  const clozeVals = {};
  const clozeWrong = new Set();
  let clozeChecked = false;
  const dictVals = {};
  const dictWrong = new Set();
  let dictChecked = false;
  const dictItems = story.sentences.map((s, idx) => {
    const re = new RegExp(wordReSrc, 'gi');
    const ws = [];
    let m;
    while ((m = re.exec(s.en))) ws.push(m[0].toLowerCase());
    return { ...s, idx, words: ws };
  }).filter(x => x.words.length > 0);

  // 每个目标词在故事里的原句 + 所在段中文译文
  const wordContext = {};
  sWords.forEach(w => {
    const re = new RegExp('\\b' + escapeRe(w) + '\\b', 'i');
    for (let pi = 0; pi < story.paragraphs.length; pi++) {
      const para = story.paragraphs[pi];
      if (!re.test(para)) continue;
      const sents = para.split(/(?<=[.!?])\s+(?=["“'‘]?[A-Z0-9])/).map(x => x.trim()).filter(Boolean);
      const sentence = sents.find(x => re.test(x)) || para;
      wordContext[w] = { sentence, zh: (story.zh || [])[pi] || '' };
      break;
    }
  });

  // ---------- 音频 ----------
  let fullAudio = null;
  let fullPlaying = false;
  let clipAudio = null;
  let sheetWord = '';

  function stopFull() {
    if (fullAudio) {
      try { fullAudio.onended = null; fullAudio.pause(); } catch (_) { /* ignore */ }
    }
    fullPlaying = false;
    const btn = root.querySelector('#btn-play-story');
    if (btn) btn.innerHTML = `${icon('play', 15)} 听整篇`;
  }
  function playClip(url) {
    try {
      stopFull();
      if (!clipAudio) clipAudio = new Audio();
      clipAudio.pause();
      clipAudio.src = url;
      clipAudio.play().catch(() => toast('音频加载失败，请检查网络后重试'));
    } catch (_) { toast('当前浏览器无法播放音频'); }
  }
  function toggleFullStory() {
    if (fullPlaying) { stopFull(); return; }
    if (!fullAudio) fullAudio = new Audio();
    let i = 0;
    fullPlaying = true;
    const btn = root.querySelector('#btn-play-story');
    if (btn) btn.innerHTML = `${icon('pause', 15)} 停止播放`;
    const playNext = () => {
      if (!fullPlaying) return;
      if (i >= story.sentences.length) { stopFull(); return; }
      fullAudio.src = audioUrl(story.sentences[i].audio);
      i += 1;
      fullAudio.play().catch(() => { stopFull(); toast('音频加载失败，请检查网络后重试'); });
    };
    fullAudio.onended = playNext;
    playNext();
  }

  // ---------- 录音（跟读） ----------
  let mediaRecorder = null;
  let recStream = null;
  let recKey = null;
  const recUrls = {};
  function stopRecording() {
    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
      try { mediaRecorder.stop(); } catch (_) { /* ignore */ }
    }
  }
  function cleanup() {
    stopFull();
    if (clipAudio) { try { clipAudio.pause(); clipAudio.src = ''; } catch (_) { /* ignore */ } }
    stopRecording();
    if (recStream) { try { recStream.getTracks().forEach(t => t.stop()); } catch (_) { /* ignore */ } }
    Object.values(recUrls).forEach(u => { try { URL.revokeObjectURL(u); } catch (_) { /* ignore */ } });
  }
  window.__cet6Cleanup = cleanup;

  // ---------- 工具：高亮 / 挖空 ----------
  function highlighted(text) {
    const re = new RegExp(wordReSrc, 'gi');
    let out = '', last = 0, m;
    while ((m = re.exec(text))) {
      out += esc(text.slice(last, m.index));
      out += `<button type="button" class="story-target" data-word="${esc(m[0].toLowerCase())}">${esc(m[0])}</button>`;
      last = m.index + m[0].length;
    }
    out += esc(text.slice(last));
    return out;
  }

  function blanked(text, kind) {
    const re = new RegExp(wordReSrc, 'gi');
    let out = '', last = 0, m;
    while ((m = re.exec(text))) {
      const w = m[0].toLowerCase();
      const val = kind === 'cloze' ? (clozeVals[w] || '') : (dictVals[w] || '');
      const wrong = kind === 'cloze' ? clozeWrong.has(w) : dictWrong.has(w);
      const checked = kind === 'cloze' ? clozeChecked : dictChecked;
      let cls = 'blank-input';
      if (checked) cls += wrong ? ' wrong' : ' correct';
      out += esc(text.slice(last, m.index));
      out += `<span class="blank-wrap"><input class="${cls}" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"
        data-blank="${esc(w)}" data-kind="${kind}" value="${esc(val)}" placeholder="${esc(w[0])}…"
        style="width:${Math.max(62, w.length * 11 + 22)}px" aria-label="填写单词"><span class="blank-ans">${checked && wrong ? '→ ' + esc(w) : ''}</span></span>`;
      last = m.index + m[0].length;
    }
    out += esc(text.slice(last));
    return out;
  }

  // ---------- 步骤渲染 ----------
  const stage = () => root.querySelector('#story-stage');
  const stepsEl = () => root.querySelector('#story-steps');

  function paintSteps() {
    const box = stepsEl();
    if (!box) return;
    box.innerHTML = STEPS.map((label, i) => {
      const done = finished || i < step;
      const clickable = i <= 3 && !finished;
      return `<button type="button" class="story-step ${i === step ? 'active' : ''} ${done ? 'done' : ''}" ${clickable ? `data-step="${i}"` : 'disabled'}>
        <span class="ss-num">${done && i !== step ? '✓' : i + 1}</span><span>${label}</span>
      </button>`;
    }).join('<span class="ss-arrow">›</span>');
  }

  function goStep(n) {
    if (finished || n < 0 || n > 3) return;
    stopFull();
    stopRecording();
    maxStep = Math.max(maxStep, n);
    step = n;
    paint();
    window.scrollTo(0, 0);
  }

  function paint() {
    paintSteps();
    if (step === 0) paintRead();
    else if (step === 1) paintCloze();
    else if (step === 2) paintDictation();
    else if (step === 3) paintShadow();
    else paintDone();
  }

  function paintRead() {
    stage().innerHTML = `
      <div class="story-card">
        <div class="story-head-row">
          <div>
            <div class="eyebrow">STORY ${esc(story.id.toUpperCase())}</div>
            <h2 class="story-title">${esc(story.title)}</h2>
            <div class="story-title-zh">${esc(story.titleZh || '')}</div>
          </div>
          <button class="btn soft sm" type="button" id="btn-play-story">${icon('play', 15)} 听整篇</button>
        </div>
        <p class="tiny muted story-tip">先通读一遍故事，点<b>高亮词</b>可看音标、释义和发音；读不懂的地方结合上下文猜一猜。</p>
        <div class="story-text">
          ${story.paragraphs.map(p => `<p>${highlighted(p)}</p>`).join('')}
        </div>
        <details class="story-zh">
          <summary>查看中文译文</summary>
          <div class="story-zh-body">${(story.zh || []).map(z => `<p>${esc(z)}</p>`).join('')}</div>
        </details>
        <div class="story-terms">
          <div class="ex-label">本篇目标词（${sWords.length} 个）</div>
          <div class="story-term-chips">${sWords.map(w => `<button type="button" class="story-chip" data-word="${esc(w)}">${esc(w)}</button>`).join('')}</div>
        </div>
        <div class="btn-row mt-16" style="justify-content:center">
          <button class="btn primary" type="button" data-act="go-cloze">读完了，开始挖空填词 ${icon('right', 14)}</button>
        </div>
      </div>`;
  }

  function clozeResultText() {
    if (!clozeChecked) return '';
    const total = sWords.length;
    const wrong = sWords.filter(w => clozeWrong.has(w)).length;
    return `填对 ${total - wrong} / ${total}${wrong ? `，${wrong} 个待加强` : '，全对！'}`;
  }

  function paintCloze() {
    stage().innerHTML = `
      <div class="story-card">
        <h2 class="story-step-title">挖空填词 <small>看语境填出目标词</small></h2>
        <p class="tiny muted">把每个空补完整（首字母已提示），填完点「检查」。</p>
        <div class="story-text cloze-text">
          ${story.paragraphs.map(p => `<p>${blanked(p, 'cloze')}</p>`).join('')}
        </div>
        <div class="btn-row mt-16 story-nav" style="justify-content:center">
          <button class="btn ghost sm" type="button" data-act="prev-step">${icon('left', 13)} 上一步</button>
          ${clozeChecked
            ? `<button class="btn soft" type="button" data-act="redo-cloze">重做错的</button>`
            : `<button class="btn primary" type="button" data-act="check-cloze">检查答案</button>`}
          <button class="btn ${clozeChecked ? 'primary' : 'soft'}" type="button" data-act="go-dict">下一步：听写 ${icon('right', 14)}</button>
        </div>
        <div class="ex-tip story-result-tip" id="cloze-result" ${clozeChecked ? '' : 'hidden'}>${esc(clozeResultText())}</div>
      </div>`;
  }

  function dictResultText() {
    if (!dictChecked) return '';
    const total = sWords.length;
    const wrong = sWords.filter(w => dictWrong.has(w)).length;
    return `听写正确 ${total - wrong} / ${total}${wrong ? `，写错的词：${sWords.filter(w => dictWrong.has(w)).join('、')}` : '，全对！'}`;
  }

  function paintDictation() {
    stage().innerHTML = `
      <div class="story-card">
        <h2 class="story-step-title">听写 <small>听整句，只写目标词</small></h2>
        <p class="tiny muted">点「播放这句」听整句，把句子里出现的${sWords.length}个目标词写进输入框（每个空一个词）；可反复听。写完统一检查。</p>
        <div class="dict-list">
          ${dictItems.map((it, i) => `
            <div class="dict-card" data-dcard="${i}">
              <div class="dict-head">
                <span class="dict-no">第 ${i + 1} 句</span>
                <span class="muted tiny">${it.words.length} 个目标词</span>
                <button class="btn soft sm" type="button" data-play-sentence="${it.idx}">${icon('play', 13)} 播放这句</button>
              </div>
              <div class="dict-inputs">
                ${it.words.map(w => {
                  const val = dictVals[w] || '';
                  const wrong = dictWrong.has(w);
                  let cls = 'blank-input';
                  if (dictChecked) cls += wrong ? ' wrong' : ' correct';
                  return `<span class="dict-blank"><input class="${cls}" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"
                    data-blank="${esc(w)}" data-kind="dict" value="${esc(val)}" aria-label="听写目标词"><span class="dict-ans">${dictChecked && wrong ? esc(w) : ''}</span></span>`;
                }).join('')}
              </div>
              <div class="dict-reveal" ${dictChecked ? '' : 'hidden'}><b>原文：</b>${highlighted(it.en)}</div>
            </div>`).join('')}
        </div>
        <div class="btn-row mt-16 story-nav" style="justify-content:center">
          <button class="btn ghost sm" type="button" data-act="prev-step">${icon('left', 13)} 上一步</button>
          ${dictChecked
            ? `<button class="btn soft" type="button" data-act="redo-dict">重做错的</button>`
            : `<button class="btn primary" type="button" data-act="check-dict">检查听写</button>`}
          <button class="btn ${dictChecked ? 'primary' : 'soft'}" type="button" data-act="go-shadow">下一步：跟读 ${icon('right', 14)}</button>
        </div>
        <div class="ex-tip story-result-tip" id="dict-result" ${dictChecked ? '' : 'hidden'}>${esc(dictResultText())}</div>
      </div>`;
  }

  function paintShadow() {
    const recSupported = Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
    stage().innerHTML = `
      <div class="story-card">
        <h2 class="story-step-title">跟读 <small>听一句、录一句、回放自评</small></h2>
        ${recSupported
          ? '<p class="tiny muted">点「听原句」→「开始跟读」模仿语调 →「停止」→「听我的」对比；不需要每句都录，挑不顺口的练即可。</p>'
          : '<div class="banner coral"><span class="b-icon">' + icon('info', 17) + '</span><span>当前浏览器不支持录音，可直接点「听原句」跟读。</span></div>'}
        <div class="shadow-list">
          ${story.sentences.map((s, i) => `
            <div class="shadow-card" data-shadow="${i}">
              <div class="shadow-en">${highlighted(s.en)}</div>
              <div class="shadow-actions">
                <button class="btn soft sm" type="button" data-play-sentence="${i}">${icon('play', 13)} 听原句</button>
                ${recSupported ? `<button class="btn soft sm" type="button" data-act="record" data-sidx="${i}">🎤 开始跟读</button>` : ''}
                <span class="shadow-my ${recUrls[i] ? '' : 'hidden'}" data-mine="${i}"><button class="btn ghost sm" type="button" data-play-mine="${i}">▶ 听我的</button></span>
              </div>
            </div>`).join('')}
        </div>
        <div class="btn-row mt-16 story-nav" style="justify-content:center">
          <button class="btn ghost sm" type="button" data-act="prev-step">${icon('left', 13)} 上一步</button>
          <button class="btn primary" type="button" data-act="finish-story">完成故事，记入复习计划 ✓</button>
        </div>
      </div>`;
  }

  function paintDone() {
    const total = sWords.length;
    const wrongWords = sWords.filter(w => clozeWrong.has(w) || dictWrong.has(w));
    const perfect = total - wrongWords.length;
    stage().innerHTML = `
      <div class="story-card story-done">
        <div class="finish-ring">${icon('check', 34, 2.4)}</div>
        <h3>故事学完啦</h3>
        <p>${esc(story.titleZh || story.title)} · ${esc(story.id.toUpperCase())}</p>
        <div class="finish-stats">
          <div><b>${total}</b><span>目标词</span></div>
          <div><b>${perfect}</b><span>全对</span></div>
          <div><b>${wrongWords.length}</b><span>需加强</span></div>
        </div>
        ${wrongWords.length ? `<div class="story-wrong">
          <div class="ex-label">需加强的词（已排到近期复习）</div>
          ${wrongWords.map(w => {
            const info = wordMap.get(w) || { w, t: '' };
            const cw = clozeWrong.has(w) ? '挖空' : '';
            const dw = dictWrong.has(w) ? '听写' : '';
            return `<div class="story-wrong-row"><b>${esc(w)}</b><span class="muted">${esc(info.t || '')}</span><span class="chip amber tiny">${[cw, dw].filter(Boolean).join(' / ')}错</span></div>`;
          }).join('')}
        </div>` : '<div class="banner teal"><span class="b-icon">' + icon('sparkles', 17) + '</span><span>全部一次通过！明天到期复习会再见到它们。</span></div>'}
        <div class="btn-row mt-16" style="justify-content:center">
          ${nextStory ? `<button class="btn primary" type="button" data-act="next-story" data-next="${esc(nextStory.id)}">下一篇故事 ${icon('right', 14)}</button>` : ''}
          <a class="btn soft" href="#/vocab?src=cet6&mode=review">快速复习到期词</a>
          <a class="btn ghost" href="#/today">回到今日</a>
        </div>
      </div>`;
  }

  // ---------- 事件 ----------
  const rootHTML = () => `
    <div class="page story-page">
      <div class="page-head">
        <a class="back-link" href="#/today">${icon('left', 14)} 今日任务</a>
        <div class="eyebrow">VOCABULARY · STORY</div>
        <h1>故事背单词</h1>
        <p class="sub">${esc(story.titleZh || story.title)} · 第 ${storyNo} / ${stories.length} 篇 · ${sWords.length} 个目标词 · 已学完 ${storyDoneCount()} 篇</p>
      </div>
      <div class="story-steps" id="story-steps"></div>
      <p class="tiny faint center story-steps-tip">点上方任意步骤都能切换：读故事 → 挖空填词 → 听写 → 跟读</p>
      <div id="story-stage"></div>
      <p class="tiny faint center mt-12"><a href="#/vocab?src=cet6&mode=review">今天到期词？去快速复习 →</a></p>
      <p class="tiny faint center">故事与译文由 AI 生成并经程序校验（目标词完整、篇幅达标），仅供学习参考。</p>
      ${sourceNote()}
      <div class="word-sheet" id="word-sheet" hidden>
        <div class="word-sheet-card">
          <button class="word-sheet-close" type="button" data-act="close-sheet" aria-label="关闭">×</button>
          <div class="ws-word-row"><span class="ws-word" id="ws-word"></span><span class="ws-phon" id="ws-phon"></span></div>
          <div class="ws-trans" id="ws-trans"></div>
          <div class="ws-context" id="ws-context"></div>
          <div class="ws-actions">
            <button class="btn soft sm" type="button" data-act="prev-word">← 上一个词</button>
            <button class="btn primary sm" type="button" data-act="play-word">${icon('volume', 15)} 听发音</button>
            <button class="btn soft sm" type="button" data-act="next-word">下一个词 →</button>
          </div>
        </div>
      </div>
    </div>`;

  function openSheet(w) {
    const info = wordMap.get(w);
    if (!info) return;
    sheetWord = w;
    const sheet = root.querySelector('#word-sheet');
    root.querySelector('#ws-word').textContent = info.w;
    root.querySelector('#ws-phon').textContent = [info.p ? `/${info.p}/` : '', info.uk && info.uk !== info.p ? `英 /${info.uk}/` : ''].filter(Boolean).join(' · ');
    root.querySelector('#ws-trans').textContent = info.t || '';
    const ctx = wordContext[w];
    const ctxBox = root.querySelector('#ws-context');
    if (ctx) {
      const marked = esc(ctx.sentence).replace(new RegExp('\\b(' + escapeRe(w) + ')\\b', 'gi'), '<mark>$1</mark>');
      ctxBox.innerHTML = `<div class="ws-ctx-label">故事原句</div><div class="ws-ctx-en">${marked}</div>` +
        (ctx.zh ? `<div class="ws-ctx-label">本段译文</div><div class="ws-ctx-zh">${esc(ctx.zh)}</div>` : '');
    } else {
      ctxBox.innerHTML = '';
    }
    sheet.hidden = false;
    playClip(audioUrl('audio/words/' + w + '.mp3'));
  }
  function stepWord(delta) {
    if (!sheetWord) return;
    const idx = sWords.indexOf(sheetWord);
    const next = sWords[(idx + delta + sWords.length) % sWords.length];
    if (next) openSheet(next);
  }
  function closeSheet() {
    const sheet = root.querySelector('#word-sheet');
    if (sheet) sheet.hidden = true;
  }

  root.innerHTML = rootHTML();
  paint();

  root.onclick = async (e) => {
    const stepBtn = e.target.closest('[data-step]');
    if (stepBtn) { goStep(parseInt(stepBtn.dataset.step, 10)); return; }
    const wordBtn = e.target.closest('[data-word]');
    if (wordBtn) { openSheet(wordBtn.dataset.word); return; }
    const playSent = e.target.closest('[data-play-sentence]');
    if (playSent) {
      const idx = parseInt(playSent.dataset.playSentence, 10);
      const s = story.sentences[idx];
      if (s) playClip(audioUrl(s.audio));
      return;
    }
    const playMine = e.target.closest('[data-play-mine]');
    if (playMine) {
      const url = recUrls[parseInt(playMine.dataset.playMine, 10)];
      if (url) playClip(url);
      return;
    }
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    switch (act) {
      case 'close-sheet': closeSheet(); break;
      case 'play-word': if (sheetWord) playClip(audioUrl('audio/words/' + sheetWord + '.mp3')); break;
      case 'prev-word': stepWord(-1); break;
      case 'next-word': stepWord(1); break;
      case 'prev-step': goStep(step - 1); break;
      case 'go-cloze': maxStep = Math.max(maxStep, 1); goStep(1); break;
      case 'go-dict': maxStep = Math.max(maxStep, 2); goStep(2); break;
      case 'go-shadow': maxStep = Math.max(maxStep, 3); goStep(3); break;
      case 'check-cloze': {
        const inputs = root.querySelectorAll('.blank-input[data-kind="cloze"]');
        let wrongNow = 0;
        inputs.forEach(inp => {
          const w = inp.dataset.blank;
          const val = (inp.value || '').trim().toLowerCase();
          clozeVals[w] = inp.value.trim();
          if (val !== w) { clozeWrong.add(w); wrongNow++; }
          inp.classList.toggle('correct', val === w);
          inp.classList.toggle('wrong', val !== w);
          const ans = inp.parentElement.querySelector('.blank-ans');
          if (ans) ans.textContent = val === w ? '' : '→ ' + w;
        });
        clozeChecked = true;
        const tip = root.querySelector('#cloze-result');
        if (tip) { tip.hidden = false; tip.textContent = clozeResultText(); }
        const row = root.querySelector('.story-nav');
        if (row) row.innerHTML = `<button class="btn ghost sm" type="button" data-act="prev-step">${icon('left', 13)} 上一步</button><button class="btn soft" type="button" data-act="redo-cloze">重做错的</button><button class="btn primary" type="button" data-act="go-dict">下一步：听写 ${icon('right', 14)}</button>`;
        if (!wrongNow) toast('全对！', 'success');
        break;
      }
      case 'redo-cloze': {
        root.querySelectorAll('.blank-input[data-kind="cloze"].wrong').forEach(inp => {
          const w = inp.dataset.blank;
          clozeWrong.delete(w);
          delete clozeVals[w];
          inp.value = '';
          inp.classList.remove('wrong');
          const ans = inp.parentElement.querySelector('.blank-ans');
          if (ans) ans.textContent = '';
        });
        const tip = root.querySelector('#cloze-result');
        if (tip) tip.textContent = clozeResultText();
        break;
      }
      case 'check-dict': {
        const inputs = root.querySelectorAll('.blank-input[data-kind="dict"]');
        let wrongNow = 0;
        inputs.forEach(inp => {
          const w = inp.dataset.blank;
          const val = (inp.value || '').trim().toLowerCase();
          dictVals[w] = inp.value.trim();
          if (val !== w) { dictWrong.add(w); wrongNow++; }
          inp.classList.toggle('correct', val === w);
          inp.classList.toggle('wrong', val !== w);
          const ans = inp.parentElement.querySelector('.dict-ans');
          if (ans) ans.textContent = val === w ? '' : w;
        });
        dictChecked = true;
        root.querySelectorAll('.dict-reveal').forEach(d => { d.hidden = false; });
        const tip = root.querySelector('#dict-result');
        if (tip) { tip.hidden = false; tip.textContent = dictResultText(); }
        const row = root.querySelector('.story-nav');
        if (row) row.innerHTML = `<button class="btn ghost sm" type="button" data-act="prev-step">${icon('left', 13)} 上一步</button><button class="btn soft" type="button" data-act="redo-dict">重做错的</button><button class="btn primary" type="button" data-act="go-shadow">下一步：跟读 ${icon('right', 14)}</button>`;
        if (!wrongNow) toast('听写全对！', 'success');
        break;
      }
      case 'redo-dict': {
        root.querySelectorAll('.blank-input[data-kind="dict"].wrong').forEach(inp => {
          const w = inp.dataset.blank;
          dictWrong.delete(w);
          delete dictVals[w];
          inp.value = '';
          inp.classList.remove('wrong');
          const ans = inp.parentElement.querySelector('.dict-ans');
          if (ans) ans.textContent = '';
        });
        const tip = root.querySelector('#dict-result');
        if (tip) tip.textContent = dictResultText();
        break;
      }
      case 'record': {
        const sidx = parseInt(el.dataset.sidx, 10);
        if (mediaRecorder && mediaRecorder.state !== 'inactive') {
          try { mediaRecorder.stop(); } catch (_) { /* ignore */ }
          return;
        }
        try {
          recKey = sidx;
          recStream = await navigator.mediaDevices.getUserMedia({ audio: true });
          const chunks = [];
          mediaRecorder = new MediaRecorder(recStream);
          mediaRecorder.ondataavailable = ev => { if (ev.data && ev.data.size) chunks.push(ev.data); };
          mediaRecorder.onstop = () => {
            const blob = new Blob(chunks, { type: mediaRecorder.mimeType || 'audio/webm' });
            if (recUrls[recKey]) { try { URL.revokeObjectURL(recUrls[recKey]); } catch (_) { /* ignore */ } }
            recUrls[recKey] = URL.createObjectURL(blob);
            const mine = root.querySelector(`[data-mine="${recKey}"]`);
            if (mine) mine.classList.remove('hidden');
            const btn = root.querySelector(`[data-act="record"][data-sidx="${recKey}"]`);
            if (btn) btn.innerHTML = '🎤 开始跟读';
            try { recStream.getTracks().forEach(t => t.stop()); } catch (_) { /* ignore */ }
            recStream = null;
            mediaRecorder = null;
          };
          mediaRecorder.start();
          el.innerHTML = '⏹ 停止录音';
          toast('开始录音，读完后点「停止录音」');
        } catch (err) {
          toast('无法录音：' + (err && err.name === 'NotAllowedError' ? '没有麦克风权限' : (err?.message || '浏览器不支持')));
        }
        break;
      }
      case 'finish-story': {
        if ((!clozeChecked || !dictChecked) && !window.confirm('还有步骤没点「检查」（挖空/听写）。直接完成的话，没检查的词会按“模糊”排到明天复习。确定结束吗？')) break;
        await finishStory();
        break;
      }
      case 'next-story': {
        cleanup();
        const nextId = el.dataset.next;
        window.location.hash = `#/vocab?src=cet6&mode=daily&story=${encodeURIComponent(nextId)}`;
        break;
      }
    }
  };

  root.oninput = (e) => {
    const inp = e.target.closest('.blank-input');
    if (!inp) return;
    const w = inp.dataset.blank;
    if (inp.dataset.kind === 'cloze') clozeVals[w] = inp.value;
    else dictVals[w] = inp.value;
  };

  async function finishStory() {
    if (finished) return;
    finished = true;
    stopFull();
    stopRecording();
    let correct = 0;
    const skipped = (!clozeChecked ? 1 : 0) + (!dictChecked ? 1 : 0);
    for (const w of sWords) {
      const wrongCount = (clozeWrong.has(w) ? 1 : 0) + (dictWrong.has(w) ? 1 : 0) + skipped;
      if (wrongCount === 0) correct += 1;
      const quality = wrongCount === 0 ? 'known' : wrongCount === 1 ? 'fuzzy' : 'forgot';
      gradeWord('cet6', w, quality, today);
    }
    markStoryDone(story.id, {
      total: sWords.length, correct,
      clozeWrong: [...clozeWrong], dictWrong: [...dictWrong],
    });
    addSession({
      kind: 'vocab', correct, total: sWords.length, src: 'cet6',
      title: `故事 ${story.id} · ${story.titleZh || story.title}`,
      minutes: Math.max(5, Math.round((Date.now() - startedAt) / 60000)),
    });
    if (linkedTask && linkedDate) {
      const res = completeLinkedTask(linkedTask, linkedDate);
      if (res) toast('今日故事任务完成 ✓', 'success');
    }
    step = 4;
    maxStep = 4;
    paint();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}
