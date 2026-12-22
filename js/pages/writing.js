/**
 * 写作训练 / 翻译训练：题干、草稿自动保存、提纲/范文/参考译文与译点、AI 批改入口（第二版）。
 * 路由：#/writing?exam=...&task=&date=       #/translation?exam=...&task=&date=
 */
import {
  state, getDraft, saveDraft, completeLinkedTask, isTaskDone,
} from '../store.js';
import {
  esc, icon, toast, confirmDialog, getExam, getMaterials, loadingHtml, errorHtml,
  refreshShell, sourceNote, pageHead,
} from '../ui.js';

function countWords(text) {
  return (String(text || '').trim().match(/[A-Za-z0-9][A-Za-z0-9'’\-]*/g) || []).length;
}
function countZh(text) {
  return String(text || '').replace(/\s+/g, '').length;
}

function paragraphsHtml(text, cls = '') {
  return String(text || '').split(/\n+/).map(s => s.trim()).filter(Boolean)
    .map(p => `<p class="${cls}">${esc(p)}</p>`).join('');
}

function aiCard(exam, kind) {
  const hasKey = Boolean(state.settings.deepseekKey);
  return `
    <div class="ai-card">
      <span class="ai-icon">${icon('sparkles', 20)}</span>
      <div class="ai-text">
        <strong>AI 批改 · 第二版开放</strong>
        <span>将调用 DeepSeek 按六级评分标准批改你的${kind === 'writing' ? '作文（内容、结构、语言、拼写）' : '译文（准确、通顺、词汇语法）'}，给出逐句修改建议。Key 只保存在本机浏览器，不会随备份导出。</span>
        <div class="btn-row mt-8">
          <button class="btn ghost sm" type="button" disabled title="第二版开放">即将上线</button>
          <a class="link-btn small" href="#/settings">${hasKey ? 'DeepSeek Key 已在本机保存 ✓' : '去设置填入 DeepSeek Key'}</a>
        </div>
      </div>
    </div>`;
}

function completeButton(linkedTask, linkedDate) {
  if (!linkedTask || !linkedDate) return '';
  const done = isTaskDone(linkedDate, linkedTask);
  return `<div class="btn-row mt-12">
    <button class="btn ${done ? 'soft' : 'primary'}" type="button" data-act="complete" ${done ? 'disabled' : ''}>
      ${done ? '✓ 今日任务已完成' : '标记本次训练完成'}
    </button>
    <a class="btn ghost sm" href="#/today?date=${encodeURIComponent(linkedDate)}">回到今日任务</a>
  </div>`;
}

async function loadContext(root, params, kind) {
  refreshShell();
  const examId = params.get('exam') || '';
  root.innerHTML = loadingHtml('正在加载题目…');
  let exam, materials;
  try {
    [exam, materials] = await Promise.all([getExam(examId), getMaterials()]);
  } catch (err) {
    root.innerHTML = errorHtml(err);
    return null;
  }
  const mat = materials?.[exam.id] || {};
  return { exam, mat, linkedTask: params.get('task'), linkedDate: params.get('date'), kind };
}

// ---------------------------------------------------------------------------
// 写作
// ---------------------------------------------------------------------------
export async function renderWriting(root, params) {
  const ctx = await loadContext(root, params, 'writing');
  if (!ctx) return;
  const { exam, mat, linkedTask, linkedDate } = ctx;
  const w = mat.writing || {};
  const opening = w.opening || exam.writing?.opening || '';
  const prompt = w.prompt || exam.writing?.prompt || '';
  const outline = (w.outline || '').trim();
  const sample = (w.sample || '').trim();
  const sampleZh = (w.sampleZh || '').trim();
  const KEY = `writing|${exam.id}`;
  const draftKey = `draft:${KEY}`;
  let saveTimer = null;

  root.innerHTML = `
    <div class="page">
      ${pageHead({
        eyebrow: 'WRITING',
        title: '写作训练',
        sub: `${exam.label || exam.id} · 30 分钟 · 150–200 词 · 先自己写，再对照范文`,
        right: `<a class="btn ghost sm" href="#/paper?exam=${encodeURIComponent(exam.id)}">试卷详情</a>`,
      })}
      <div class="prompt-card">
        <div class="prompt-zh-label">题目 · DIRECTIONS</div>
        ${opening ? `<div class="prompt-en">${esc(opening)}</div>` : ''}
        ${prompt ? `<p class="small muted mt-12" style="line-height:1.75">${esc(prompt)}</p>` : ''}
      </div>

      <div class="card mt-12">
        <div class="card-title">${icon('edit', 19)} 我的作文</div>
        <textarea class="textarea mt-12" id="draft" spellcheck="false" placeholder="在这里写你的作文：开头用题目给出的句子，主体 2 段（论点 + 例子/经历），结尾总结。至少 150 词。">${esc(getDraft(KEY))}</textarea>
        <div class="draft-meta">
          <span id="wc">0 词</span>
          <span id="save-state">草稿自动保存在本机浏览器</span>
        </div>
        <div class="btn-row mt-12">
          <button class="btn soft sm" type="button" data-act="save">立即保存草稿</button>
          <button class="btn ghost sm" type="button" data-act="clear">清空草稿</button>
        </div>
        ${completeButton(linkedTask, linkedDate)}
      </div>

      ${outline ? `<details class="reveal mt-12">
        <summary>查看写作提纲 <span class="chip coral">先自己写完再看</span></summary>
        <div class="reveal-body outline-text">${esc(outline)}</div>
      </details>` : ''}
      ${sample ? `<details class="reveal ${outline ? '' : 'mt-12'}">
        <summary>查看范文${sampleZh ? '与参考译文' : ''} <span class="chip amber">对照结构与表达</span></summary>
        <div class="reveal-body">
          <div class="sample-essay">${paragraphsHtml(sample)}</div>
          ${sampleZh ? `<div class="sec-head"><div><h2 style="font-size:15px">参考译文</h2></div></div><div class="sample-zh">${paragraphsHtml(sampleZh)}</div>` : ''}
        </div>
      </details>` : `<div class="muted-box mt-12">本套暂无范文数据。</div>`}

      ${aiCard(exam, 'writing')}
      ${sourceNote()}
    </div>`;

  const $ = (id) => root.querySelector('#' + id);
  const ta = $('draft');
  const updateMeta = () => {
    const words = countWords(ta.value);
    $('wc').innerHTML = `<b style="color:${words >= 150 ? 'var(--green)' : 'var(--ink-2)'}">${words}</b> 词${words < 150 && ta.value ? ' · 还差 ' + (150 - words) + ' 词' : ''}`;
  };
  const flushSave = () => {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    saveDraft(KEY, ta.value);
    const s = $('save-state');
    if (s) s.textContent = `已保存 ${new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`;
  };
  updateMeta();

  root.oninput = (e) => {
    if (e.target.id !== 'draft') return;
    updateMeta();
    $('save-state').textContent = '正在输入…';
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveDraft(KEY, ta.value);
      $('save-state').textContent = `已自动保存 ${new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`;
      saveTimer = null;
    }, 500);
  };

  root.onclick = async (e) => {
    const actEl = e.target.closest('[data-act]');
    if (!actEl) return;
    const act = actEl.dataset.act;
    if (act === 'save') {
      flushSave();
      toast('草稿已保存', 'success');
    } else if (act === 'clear') {
      const ok = await confirmDialog({ title: '清空草稿', body: '确定清空这篇作文的草稿吗？清空后无法恢复。', okText: '清空', danger: true });
      if (!ok) return;
      ta.value = '';
      saveDraft(KEY, '');
      clearTimeout(saveTimer); saveTimer = null;
      updateMeta();
      $('save-state').textContent = '草稿已清空';
      toast('已清空草稿');
    } else if (act === 'complete') {
      const res = completeLinkedTask(linkedTask, linkedDate);
      if (res) {
        toast('已完成今日写作任务 ✓', 'success');
        actEl.disabled = true;
        actEl.className = 'btn soft';
        actEl.textContent = '✓ 今日任务已完成';
      }
    }
  };

  window.__cet6Cleanup = () => {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveDraft(KEY, ta.value);
    }
  };
}

// ---------------------------------------------------------------------------
// 翻译
// ---------------------------------------------------------------------------
export async function renderTranslation(root, params) {
  const ctx = await loadContext(root, params, 'translation');
  if (!ctx) return;
  const { exam, mat, linkedTask, linkedDate } = ctx;
  const t = mat.translation || {};
  const zh = (t.zh || exam.translation?.zh || '').trim();
  const sample = (t.sample || '').trim();
  const tips = (t.tips || '').trim();
  const KEY = `translation|${exam.id}`;
  let saveTimer = null;

  root.innerHTML = `
    <div class="page">
      ${pageHead({
        eyebrow: 'TRANSLATION',
        title: '翻译训练',
        sub: `${exam.label || exam.id} · 30 分钟 · 汉译英 180–200 字 · 先翻译，再对照参考译文与译点`,
        right: `<a class="btn ghost sm" href="#/paper?exam=${encodeURIComponent(exam.id)}">试卷详情</a>`,
      })}
      <div class="prompt-card">
        <div class="prompt-zh-label">题目 · 将下面一段话译成英语</div>
        <div class="zh-source mt-8">${esc(zh)}</div>
      </div>

      <div class="card mt-12">
        <div class="card-title">${icon('edit', 19)} 我的译文</div>
        <textarea class="textarea mt-12" id="draft" spellcheck="false" placeholder="在这里写你的译文。先找主干（谁做什么），再补修饰；卡住的词先绕过，用会说的简单词替换。">${esc(getDraft(KEY))}</textarea>
        <div class="draft-meta">
          <span id="wc">0 字</span>
          <span id="save-state">草稿自动保存在本机浏览器</span>
        </div>
        <div class="btn-row mt-12">
          <button class="btn soft sm" type="button" data-act="save">立即保存草稿</button>
          <button class="btn ghost sm" type="button" data-act="clear">清空草稿</button>
        </div>
        ${completeButton(linkedTask, linkedDate)}
      </div>

      ${sample || tips ? `<details class="reveal mt-12">
        <summary>查看参考译文与译点 <span class="chip coral">先自己写完再看</span></summary>
        <div class="reveal-body">
          ${sample ? `<div class="sample-essay">${paragraphsHtml(sample)}</div>` : ''}
          ${tips ? `<div class="sec-head"><div><h2 style="font-size:15px">译点提示</h2></div></div><div class="tips-text">${esc(tips)}</div>` : ''}
        </div>
      </details>` : `<div class="muted-box mt-12">本套暂无参考译文数据。</div>`}

      ${aiCard(exam, 'translation')}
      ${sourceNote()}
    </div>`;

  const $ = (id) => root.querySelector('#' + id);
  const ta = $('draft');
  const updateMeta = () => {
    const n = countZh(ta.value);
    $('wc').innerHTML = `已译 <b>${n}</b> 字`;
  };
  const flushSave = () => {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    saveDraft(KEY, ta.value);
    const s = $('save-state');
    if (s) s.textContent = `已保存 ${new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`;
  };
  updateMeta();

  root.oninput = (e) => {
    if (e.target.id !== 'draft') return;
    updateMeta();
    $('save-state').textContent = '正在输入…';
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveDraft(KEY, ta.value);
      $('save-state').textContent = `已自动保存 ${new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`;
      saveTimer = null;
    }, 500);
  };

  root.onclick = async (e) => {
    const actEl = e.target.closest('[data-act]');
    if (!actEl) return;
    const act = actEl.dataset.act;
    if (act === 'save') {
      flushSave();
      toast('译文草稿已保存', 'success');
    } else if (act === 'clear') {
      const ok = await confirmDialog({ title: '清空译文', body: '确定清空这段翻译的草稿吗？清空后无法恢复。', okText: '清空', danger: true });
      if (!ok) return;
      ta.value = '';
      saveDraft(KEY, '');
      clearTimeout(saveTimer); saveTimer = null;
      updateMeta();
      $('save-state').textContent = '草稿已清空';
      toast('已清空译文');
    } else if (act === 'complete') {
      const res = completeLinkedTask(linkedTask, linkedDate);
      if (res) {
        toast('已完成今日翻译任务 ✓', 'success');
        actEl.disabled = true;
        actEl.className = 'btn soft';
        actEl.textContent = '✓ 今日任务已完成';
      }
    }
  };

  window.__cet6Cleanup = () => {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveDraft(KEY, ta.value);
    }
  };
}
