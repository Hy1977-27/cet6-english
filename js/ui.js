/**
 * 通用 UI 工具：转义、图标、Toast、弹窗、数据加载、路由参数、播放器地址等。
 */
import { state, streakInfo } from './store.js';
import { getExamInfo } from './planner.js';

export const DATA_BASE = new URL('../data/', import.meta.url);
export const ROOT_BASE = new URL('../', import.meta.url);

// ---------------------------------------------------------------------------
// 基础
// ---------------------------------------------------------------------------
export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

export function parseHash() {
  const raw = (location.hash || '').replace(/^#\/?/, '');
  const [pathPart, queryPart] = raw.split('?');
  const parts = (pathPart || 'today').split('/').filter(Boolean);
  return {
    path: parts[0] || 'today',
    sub: parts.slice(1),
    params: new URLSearchParams(queryPart || ''),
    raw,
  };
}

export function buildHash(path, params = {}) {
  const usp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') usp.set(k, v);
  }
  const q = usp.toString();
  return `#/${path}${q ? '?' + q : ''}`;
}

export function letterAt(i) {
  return String.fromCharCode(65 + i);
}

export function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

export function fmtClock(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export function fmtDateCN(dateStr) {
  const [, m, d] = String(dateStr || '').split('-').map(Number);
  if (!m || !d) return dateStr || '';
  return `${m}月${d}日`;
}

export function fmtTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function debounce(fn, ms = 350) {
  let t = null;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

// ---------------------------------------------------------------------------
// 图标（内联 SVG，无外部依赖）
// ---------------------------------------------------------------------------
const ICON_PATHS = {
  book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20v3H6.5A2.5 2.5 0 0 1 4 20.5z"/><path d="M8 7.5h8M8 11h6"/>',
  headphones: '<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><path d="M4 14h3v6H5.5A1.5 1.5 0 0 1 4 18.5z"/><path d="M20 14h-3v6h1.5a1.5 1.5 0 0 0 1.5-1.5z"/>',
  reading: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4"/><path d="M9 12h6M9 16h4"/>',
  pen: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a15 15 0 0 1 0 18a15 15 0 0 1 0-18z"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 6.3"/><path d="M20 5v6h-6"/>',
  checklist: '<path d="M9 5h11M9 12h11M9 19h11"/><path d="m3 5 1.5 1.5L7 4"/><path d="m3 12 1.5 1.5L7 11"/><path d="m3 19 1.5 1.5L7 18"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7"/>',
  play: '<path d="M8 5.5v13l11-6.5z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M8 5h3v14H8zM13 5h3v14h-3z" fill="currentColor" stroke="none"/>',
  volume: '<path d="M11 5 6.5 9H3v6h3.5L11 19z"/><path d="M15 9a4 4 0 0 1 0 6"/><path d="M17.5 6.5a8 8 0 0 1 0 11"/>',
  speaker: '<path d="M11 5 6.5 9H3v6h3.5L11 19z"/><path d="M15 9a4 4 0 0 1 0 6"/>',
  left: '<path d="m15 5-7 7 7 7"/>',
  right: '<path d="m9 5 7 7-7 7"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  flame: '<path d="M12 3s5 4.5 5 9a5 5 0 0 1-10 0c0-1.6.6-3 1.5-4.2C9.5 9.6 10 11 11 11c1.5 0 1-3 1-8z"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14"/><path d="M10 11v6M14 11v6"/>',
  download: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M4 21h16"/>',
  upload: '<path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M4 21h16"/>',
  lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  sparkles: '<path d="M12 3l1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/><path d="M5 15l.6 1.6L7 17l-1.4.4L5 19l-.6-1.6L3 17l1.4-.4z"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  arrowUpRight: '<path d="M7 17 17 7"/><path d="M8 7h9v9"/>',
  home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v9h13v-9"/>',
  flag: '<path d="M5 21V4h9l-1 3 1 3H5"/>',
  star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9z"/>',
};

export function icon(name, size = 20, width = 1.8) {
  const body = ICON_PATHS[name] || ICON_PATHS.info;
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

export const KIND_ICON = {
  vocab: 'book', listening: 'headphones', reading: 'reading', writing: 'pen',
  translation: 'globe', review: 'refresh', checklist: 'checklist',
};

export const KIND_LABEL = {
  listening: '听力', cloze: '选词填空', matching: '信息匹配', sectionC: '仔细阅读',
  vocab: '单词', review: '复盘', writing: '写作', translation: '翻译', checklist: '清单',
};

// ---------------------------------------------------------------------------
// Toast / 弹窗
// ---------------------------------------------------------------------------
export function toast(message, type = '', ms = 2400) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  root.appendChild(el);
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 240);
  }, ms);
}

export function confirmDialog({ title = '确认', body = '', okText = '确定', cancelText = '取消', danger = false }) {
  return new Promise(resolve => {
    const root = document.getElementById('modal-root');
    root.innerHTML = `
      <div class="modal-backdrop" role="presentation">
        <div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}">
          <h3>${esc(title)}</h3>
          <p>${esc(body)}</p>
          <div class="modal-actions">
            <button class="btn ghost" data-modal="cancel">${esc(cancelText)}</button>
            <button class="btn ${danger ? 'danger' : 'primary'}" data-modal="ok">${esc(okText)}</button>
          </div>
        </div>
      </div>`;
    const close = (value) => {
      root.innerHTML = '';
      document.removeEventListener('keydown', onKey);
      resolve(value);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') close(false);
      if (e.key === 'Enter') close(true);
    };
    root.querySelector('[data-modal="cancel"]').onclick = () => close(false);
    root.querySelector('[data-modal="ok"]').onclick = () => close(true);
    root.querySelector('.modal-backdrop').onclick = (e) => {
      if (e.target.classList.contains('modal-backdrop')) close(false);
    };
    document.addEventListener('keydown', onKey);
  });
}

export function infoDialog({ title = '说明', body = '' }) {
  return new Promise(resolve => {
    const root = document.getElementById('modal-root');
    root.innerHTML = `
      <div class="modal-backdrop" role="presentation">
        <div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}">
          <h3>${esc(title)}</h3>
          <p>${esc(body)}</p>
          <div class="modal-actions">
            <button class="btn primary" data-modal="ok">知道了</button>
          </div>
        </div>
      </div>`;
    const close = () => {
      root.innerHTML = '';
      resolve(true);
    };
    root.querySelector('[data-modal="ok"]').onclick = close;
    root.querySelector('.modal-backdrop').onclick = (e) => {
      if (e.target.classList.contains('modal-backdrop')) close();
    };
  });
}

// ---------------------------------------------------------------------------
// 数据加载
// ---------------------------------------------------------------------------
const cache = { index: null, exams: new Map(), words: new Map(), materials: null };
const pending = new Map();

async function fetchJson(url) {
  let res;
  try {
    res = await fetch(url);
  } catch (e) {
    throw new Error('数据加载失败：请通过网址（http 或 https）打开本应用，不能直接双击 index.html；首次打开还需要联网。');
  }
  if (!res.ok) throw new Error(`数据文件加载失败（${res.status}）：${String(url).split('/').pop()}`);
  return res.json();
}

function once(key, loader) {
  if (!pending.has(key)) {
    pending.set(key, loader().finally(() => pending.delete(key)));
  }
  return pending.get(key);
}

export async function getIndex() {
  if (!cache.index) cache.index = await once('index', () => fetchJson(new URL('exams_index.json', DATA_BASE)));
  return cache.index;
}

export async function getExam(id) {
  if (!id) throw new Error('缺少试卷编号');
  if (!cache.exams.has(id)) {
    const data = await once('exam:' + id, () => fetchJson(new URL(`exams/${id}.json`, DATA_BASE)));
    cache.exams.set(id, data);
  }
  return cache.exams.get(id);
}

export async function getStories() {
  if (!cache.stories) {
    cache.stories = await once('stories', () => fetchJson(new URL('stories.json', DATA_BASE)));
  }
  return cache.stories;
}

export async function getWords(src = 'cet6') {
  const file = src === 'cet4' ? 'words_cet4.json' : 'words.json';
  if (!cache.words.has(file)) {
    const data = await once('words:' + file, () => fetchJson(new URL(file, DATA_BASE)));
    cache.words.set(file, data);
  }
  return cache.words.get(file);
}

export async function getMaterials() {
  if (!cache.materials) cache.materials = await once('materials', () => fetchJson(new URL('materials.json', DATA_BASE)));
  return cache.materials;
}

export function audioUrl(file) {
  return new URL(file, ROOT_BASE).href;
}

// ---------------------------------------------------------------------------
// 试卷辅助
// ---------------------------------------------------------------------------
export function flattenListening(exam) {
  const out = [];
  (exam?.listening || []).forEach(section => {
    (section.groups || []).forEach(g => {
      out.push({ ...g, sectionId: section.id, sectionName: section.name });
    });
  });
  return out.sort((a, b) => a.qlo - b.qlo).map((g, i) => ({ ...g, index: i + 1 }));
}

export function groupLabel(g) {
  return `第 ${g.index} 组 · 第 ${g.qlo}–${g.qhi} 题`;
}

export function isScorable(answer) {
  return typeof answer === 'string' && /^[A-Z]$/.test(answer);
}

// ---------------------------------------------------------------------------
// 顶部栏刷新（连续打卡、路线）
// ---------------------------------------------------------------------------
export function refreshShell() {
  const sub = document.getElementById('brand-sub');
  const count = document.getElementById('top-count');
  if (sub) {
    const exam = getExamInfo(state.settings);
    const [y, m] = exam.examDate.split('-');
    sub.textContent = `${y}.${m} · ${exam.trackName}`;
  }
  if (count) {
    const { streak } = streakInfo();
    count.textContent = streak > 0 ? `🔥 连续 ${streak} 天` : '今天开始';
  }
}

// ---------------------------------------------------------------------------
// 通用片段
// ---------------------------------------------------------------------------
export function emptyState(title, desc = '', actions = '') {
  return `
    <div class="empty">
      <div class="empty-icon">${icon('info', 26)}</div>
      <h3>${esc(title)}</h3>
      ${desc ? `<p>${esc(desc)}</p>` : ''}
      ${actions ? `<div class="btn-row" style="justify-content:center">${actions}</div>` : ''}
    </div>`;
}

export function sourceNote() {
  return `<p class="source-note">题目与答案来自公开资料（0609x 整理版等），非官方发布，仅供个人学习参考；题目版权归原考试机构所有。听力原文由音频语音识别转写、精讲解析由 AI 生成并经程序校验，如有个别识别误差以原音频为准。<br>学习数据与 API Key 只保存在当前浏览器的本机存储中，不会上传服务器。</p>`;
}

export function loadingHtml(text = '正在加载…') {
  return `<div class="loading"><span class="spinner"></span>${esc(text)}</div>`;
}

export function errorHtml(err) {
  return `<div class="error-box"><strong>加载失败</strong><br>${esc(err?.message || err)}</div>
    <div class="btn-row mt-12"><a class="btn ghost" href="#/today">返回今日</a></div>`;
}

export function pageHead({ eyebrow = '', title = '', sub = '', right = '' }) {
  return `
    <div class="page-head">
      <div class="page-head-row">
        <div>
          ${eyebrow ? `<div class="eyebrow">${esc(eyebrow)}</div>` : ''}
          <h1>${esc(title)}</h1>
          ${sub ? `<p class="sub">${esc(sub)}</p>` : ''}
        </div>
        ${right || ''}
      </div>
    </div>`;
}

export function optionsHtml({ opts = [], selected = '', answer = '', locked = false, qkey = '', part = '', qnum = '', zh = false }) {
  return `<div class="options">${opts.map((opt, i) => {
    const letter = letterAt(i);
    let cls = 'option';
    if (zh) cls += ' opt-zh';
    if (!locked && selected === letter) cls += ' selected';
    if (locked && isScorable(answer) && letter === answer) cls += ' correct';
    if (locked && selected === letter && isScorable(answer) && letter !== answer) cls += ' wrong';
    if (locked && selected === letter && !isScorable(answer)) cls += ' selected';
    if (locked && isScorable(answer) && letter !== answer && selected !== letter) cls += ' dim';
    return `<button type="button" class="${cls}" data-qkey="${esc(qkey)}" data-part="${esc(part)}" data-qnum="${esc(qnum)}" data-letter="${letter}" ${locked ? 'disabled' : ''}>
      <span class="letter">${letter}</span><span>${esc(opt)}</span>
    </button>`;
  }).join('')}</div>`;
}

export function resultBanner(correct, total) {
  if (!total) {
    return `<div class="result-banner mid"><span>本组答案暂不可判分，已按听音自测完成。</span></div>`;
  }
  const pct = Math.round(correct / total * 100);
  const cls = pct >= 80 ? 'good' : pct >= 55 ? 'mid' : 'low';
  const tip = pct >= 80 ? '状态不错，继续保持！' : pct >= 55 ? '再回听/回看错题，下一组更稳。' : '别急，把错题弄懂就是进步。';
  return `<div class="result-banner ${cls}">
    <span><span class="rb-num">${correct}</span>/ ${total} 正确 <small>（${pct}%）</small></span>
    <span><small>${esc(tip)}</small></span>
  </div>`;
}

export function chipForKind(kind) {
  const cls = kind === 'listening' ? 'blue' : kind === 'cloze' ? 'amber' : kind === 'matching' ? 'coral' : kind === 'sectionC' ? 'green' : '';
  return `<span class="chip ${cls}">${esc(KIND_LABEL[kind] || kind || '练习')}</span>`;
}

// 听力逐题精讲（数据来自 exam JSON 的 question.explain）
export function explainHtml(q, ans, sel) {
  const ex = q && q.explain;
  if (!ex) return '';
  const wrong = !sel || (ans && sel !== ans);
  const traps = ex.traps || {};
  const trapKeys = Object.keys(traps).sort();
  const para = Array.isArray(ex.paraphrase) ? ex.paraphrase : [];
  return `<details class="explain-box"${wrong ? ' open' : ''}>
    <summary>${icon('sparkles', 15)} ${wrong ? '为什么错了？看精讲' : '看精讲'}</summary>
    <div class="explain-inner">
      ${ex.evidence_en ? `<div class="ex-block ex-evidence">
        <div class="ex-label">原文依据</div>
        <p class="ex-en">${esc(ex.evidence_en)}</p>
        ${ex.evidence_zh ? `<p class="ex-zh">${esc(ex.evidence_zh)}</p>` : ''}
      </div>` : ''}
      ${ex.reason ? `<div class="ex-block"><div class="ex-label">为什么选 ${esc(ans || '')}</div><p>${esc(ex.reason)}</p></div>` : ''}
      ${para.length ? `<div class="ex-block"><div class="ex-label">同义替换</div><div class="ex-chips">${para.map(p => `<span class="ex-chip">${esc(p)}</span>`).join('')}</div></div>` : ''}
      ${trapKeys.length ? `<div class="ex-block"><div class="ex-label">干扰项为什么错</div><ul class="ex-traps">${trapKeys.map(k => `<li><b>${esc(k)}</b><span>${esc(traps[k])}</span></li>`).join('')}</ul></div>` : ''}
      ${ex.tip ? `<div class="ex-block ex-tip"><div class="ex-label">听音提示</div><p>${esc(ex.tip)}</p></div>` : ''}
    </div>
  </details>`;
}
