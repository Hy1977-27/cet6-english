/**
 * 真题题库：试卷列表（按场次分组）与试卷详情（各题型入口）。
 * 路由：#/papers    #/paper?exam=...
 */
import {
  esc, icon, toast, getIndex, getExam, loadingHtml, errorHtml, refreshShell, sourceNote,
} from '../ui.js';

function listeningBadge(e) {
  if (!e.hasListening) return '<span class="chip gray">无听力题（多题多卷）</span>';
  if (!e.hasAudio) return '<span class="chip coral">有听力题 · 暂无音频</span>';
  if (e.listeningScorable && e.listeningScorable < 25) return `<span class="chip amber">听力 25 题 · 前 ${e.listeningScorable} 题可判分</span>`;
  if (e.audioMode === 'full') return '<span class="chip blue">听力 25 题 · 整段音频</span>';
  return '<span class="chip blue">听力 25 题 · 分段音频</span>';
}

export async function renderList(root, params) {
  refreshShell();
  root.innerHTML = loadingHtml('正在加载题库…');
  let index;
  try {
    index = await getIndex();
  } catch (err) {
    root.innerHTML = errorHtml(err);
    return;
  }
  // 按场次分组，保持 index 顺序
  const sessions = [];
  for (const e of index.exams) {
    let g = sessions.find(s => s.session === e.session);
    if (!g) { g = { session: e.session, label: `${e.year}年${e.month}月`, items: [] }; sessions.push(g); }
    g.items.push(e);
  }
  const audioCount = index.exams.filter(e => e.hasAudio).length;
  const readCount = index.exams.filter(e => (e.scorableParts || []).includes('cloze')).length;

  root.innerHTML = `
    <div class="page">
      <div class="page-head">
        <div class="eyebrow">PAST PAPERS</div>
        <h1>真题题库</h1>
        <p class="sub">${index.exams.length} 套六级真题：${readCount} 套阅读与写译完整，${audioCount} 套带听力音频。点进任意一套即可开始。</p>
      </div>
      <div class="muted-box" style="margin-bottom:12px">
        <b>怎么用：</b>优先跟每日任务做；周末加量时用「整套阅读」「整套听力」限时模考。做完记得看错题本，把错题刷薄比刷更多套更提分。
      </div>
      ${sessions.map(s => `
        <div class="session-block">
          <div class="session-title"><span>${esc(s.label)}</span><span class="line"></span><span class="tiny faint">${s.items.length} 套</span></div>
          <div class="paper-grid">
            ${s.items.map(e => `
              <a class="paper-card" href="#/paper?exam=${encodeURIComponent(e.id)}">
                <div class="paper-card-top">
                  <h3>${esc(e.label)}</h3>
                  <span class="pc-go">进入 ${icon('right', 13)}</span>
                </div>
                <div class="pc-meta">第 ${e.set} 套 · 选词填空 10 · 信息匹配 10 · 仔细阅读 10 · 写作 · 翻译</div>
                <div class="chips mt-8">
                  ${listeningBadge(e)}
                  <span class="chip green">阅读 + 写译完整</span>
                </div>
              </a>`).join('')}
          </div>
        </div>`).join('')}
      ${sourceNote()}
    </div>`;
}

export async function renderPaper(root, params) {
  refreshShell();
  const examId = params.get('exam') || '';
  root.innerHTML = loadingHtml('正在加载试卷…');
  let exam, index;
  try {
    [exam, index] = await Promise.all([getExam(examId), getIndex()]);
  } catch (err) {
    root.innerHTML = errorHtml(err);
    return;
  }
  const meta = index.exams.find(e => e.id === exam.id) || {};
  const groups = exam.listening || [];
  const listenCount = groups.reduce((a, s) => a + (s.groups || []).reduce((b, g) => b + (g.questions?.length || 0), 0), 0);
  const canListen = Boolean(exam.audio && listenCount > 0);
  const note = exam.listeningMeta?.note || meta.note || '';
  const sc = exam.answers?.listening ? exam.answers.listening.filter(x => /^[A-Z]$/.test(x || '')).length : 0;

  const pos = index.exams.findIndex(e => e.id === exam.id);
  const prev = pos > 0 ? index.exams[pos - 1] : null;
  const next = pos >= 0 && pos < index.exams.length - 1 ? index.exams[pos + 1] : null;

  const listenDesc = canListen
    ? (exam.audio?.mode === 'full' ? '25 题 · 整段音频（可暂停/拖动）' : `${listenCount} 题 · ${(exam.audio.groups || []).length} 段音频`)
    : (note || '本套暂无听力音频');

  root.innerHTML = `
    <div class="page">
      <a class="back-link" href="#/papers">${icon('left', 14)} 真题题库</a>
      <div class="detail-hero">
        <div class="eyebrow" style="color:#ffe0ae">CET-6 · ${esc(exam.session || '')}</div>
        <h1>${esc(exam.label || exam.id)}</h1>
        <p>第 ${exam.set || '?'} 套 · 选词填空 · 信息匹配 · 仔细阅读 · 写作 · 翻译${listenCount ? ' · 听力' : ''}</p>
      </div>

      ${note ? `<div class="banner teal mt-12"><span class="b-icon">${icon('info', 17)}</span><span>${esc(note)}</span></div>` : ''}

      <div class="sec-head">
        <div><h2>选择练习内容</h2><div class="sec-sub">每项都可单独判分；答题记录自动保存</div></div>
      </div>
      <div class="action-grid">
        ${canListen
          ? `<a class="action-card" href="#/listening?exam=${encodeURIComponent(exam.id)}&g=all">
              <span class="ac-icon k-listening">${icon('headphones', 20)}</span>
              <strong>听力练习${sc && sc < 25 ? `（${sc} 题可判分）` : ''}</strong>
              <span>${esc(listenDesc)}</span>
            </a>`
          : `<div class="action-card disabled" aria-disabled="true">
              <span class="ac-icon k-listening">${icon('headphones', 20)}</span>
              <strong>听力暂不可用</strong>
              <span>${esc(listenDesc)}</span>
            </div>`}
        <a class="action-card" href="#/reading?exam=${encodeURIComponent(exam.id)}&part=cloze">
          <span class="ac-icon k-reading">${icon('reading', 20)}</span>
          <strong>选词填空</strong>
          <span>10 题 · 15 选 10 · 建议 8 分钟</span>
        </a>
        <a class="action-card" href="#/reading?exam=${encodeURIComponent(exam.id)}&part=matching">
          <span class="ac-icon k-reading">${icon('reading', 20)}</span>
          <strong>信息匹配</strong>
          <span>10 题 · 段落匹配 · 建议 12 分钟</span>
        </a>
        <a class="action-card" href="#/reading?exam=${encodeURIComponent(exam.id)}&part=sectionC&p=0">
          <span class="ac-icon k-reading">${icon('reading', 20)}</span>
          <strong>仔细阅读 · 第一篇</strong>
          <span>5 题 · 建议 10 分钟</span>
        </a>
        <a class="action-card" href="#/reading?exam=${encodeURIComponent(exam.id)}&part=sectionC&p=1">
          <span class="ac-icon k-reading">${icon('reading', 20)}</span>
          <strong>仔细阅读 · 第二篇</strong>
          <span>5 题 · 建议 10 分钟</span>
        </a>
        <a class="action-card" href="#/reading?exam=${encodeURIComponent(exam.id)}&part=all">
          <span class="ac-icon k-review">${icon('target', 20)}</span>
          <strong>整套阅读</strong>
          <span>30 题 · 限时 40 分钟模考</span>
        </a>
        <a class="action-card" href="#/writing?exam=${encodeURIComponent(exam.id)}">
          <span class="ac-icon k-writing">${icon('pen', 20)}</span>
          <strong>写作训练</strong>
          <span>题目 + 草稿 + 提纲/范文</span>
        </a>
        <a class="action-card" href="#/translation?exam=${encodeURIComponent(exam.id)}">
          <span class="ac-icon k-translation">${icon('globe', 20)}</span>
          <strong>翻译训练</strong>
          <span>中文原文 + 草稿 + 参考译文/译点</span>
        </a>
      </div>

      <div class="paper-nav">
        ${prev ? `<a class="btn ghost sm" href="#/paper?exam=${encodeURIComponent(prev.id)}">${icon('left', 14)} ${esc(prev.short)}</a>` : '<span></span>'}
        ${next ? `<a class="btn ghost sm" href="#/paper?exam=${encodeURIComponent(next.id)}">${esc(next.short)} ${icon('right', 14)}</a>` : '<span></span>'}
      </div>
      ${sourceNote()}
    </div>`;
}
