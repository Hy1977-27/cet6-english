/**
 * 错题本：听力 / 选词填空 / 信息匹配 / 仔细阅读 的错题自动汇总，可写错因、标记已掌握、删除。
 * 路由：#/wrongbook?task=&date=
 */
import {
  state, wrongList, updateWrong, removeWrong, completeLinkedTask, isTaskDone, localDateStr,
} from '../store.js';
import {
  esc, icon, toast, confirmDialog, refreshShell, chipForKind, emptyState, sourceNote, explainHtml,
} from '../ui.js';

const FILTERS = [
  { key: 'all', label: '全部' },
  { key: 'todo', label: '未掌握' },
  { key: 'mastered', label: '已掌握' },
  { key: 'listening', label: '听力' },
  { key: 'cloze', label: '选词填空' },
  { key: 'matching', label: '信息匹配' },
  { key: 'sectionC', label: '仔细阅读' },
];

let filter = 'all';

function matchFilter(item, f) {
  if (f === 'todo') return !item.mastered;
  if (f === 'mastered') return Boolean(item.mastered);
  if (f === 'all') return true;
  return item.kind === f;
}

function fmtDateShort(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function chosenLabel(item) {
  if (!item.chosen) return '未作答';
  return `${item.chosen}${item.chosenText ? '. ' + item.chosenText : ''}`;
}
function answerLabel(item) {
  return `${item.answer || '?'}${item.answerText ? '. ' + item.answerText : ''}`;
}

function itemHtml(item) {
  const opts = Array.isArray(item.opts) ? item.opts : [];
  return `
    <div class="wrong-item ${item.mastered ? 'mastered' : ''}" data-item="${esc(item.id)}">
      <div class="wrong-head">
        ${chipForKind(item.kind)}
        <span class="tiny faint">${esc(item.examLabel || item.examId || '')} · ${fmtDateShort(item.createdAt)}${item.attempts > 1 ? ` · 错 ${item.attempts} 次` : ''}</span>
        <span class="spacer"></span>
        ${item.mastered ? '<span class="chip green">已掌握</span>' : ''}
      </div>
      <div class="wrong-q">${esc(item.question || '')}</div>
      ${item.context ? `<div class="wrong-context">${esc(item.context)}</div>` : ''}
      ${opts.length ? `<div class="wrong-opts">
        ${opts.map((opt, i) => {
          const letter = String.fromCharCode(65 + i);
          const isCorrect = letter === item.answer;
          const isChosen = letter === item.chosen;
          return `<div class="wrong-opt ${isCorrect ? 'is-correct' : ''} ${isChosen && !isCorrect ? 'is-chosen' : ''}">
            <span class="letter">${letter}</span><span>${esc(opt)}${isChosen ? '（你选的）' : ''}</span>
          </div>`;
        }).join('')}
      </div>` : ''}
      <div class="wrong-answer-row">
        <span class="ans-pill bad">你的答案：${esc(chosenLabel(item))}</span>
        <span class="ans-pill good">正确答案：${esc(answerLabel(item))}</span>
      </div>
      ${item.explain ? explainHtml({ explain: item.explain }, item.answer, item.answer) : ''}
      <div class="wrong-note">
        <input class="input" type="text" data-note="${esc(item.id)}" maxlength="160"
          placeholder="写一句错因（如：没听出同义替换 / 词性判断错）" value="${esc(item.note || '')}">
        <button class="btn soft sm" type="button" data-act="${item.mastered ? 'unmaster' : 'master'}" data-id="${esc(item.id)}">${item.mastered ? '取消掌握' : '标记已掌握'}</button>
        <button class="btn ghost sm" type="button" data-act="delete" data-id="${esc(item.id)}">删除</button>
      </div>
    </div>`;
}

export async function render(root, params) {
  refreshShell();
  const linkedTask = params.get('task');
  const linkedDate = params.get('date');
  let noteTimers = {};

  function paint() {
    const all = wrongList();
    const todoCount = all.filter(i => !i.mastered).length;
    const masteredCount = all.length - todoCount;
    const list = all.filter(i => matchFilter(i, filter));
    const taskDone = Boolean(linkedTask && linkedDate && isTaskDone(linkedDate, linkedTask));

    root.innerHTML = `
      <div class="page">
        <div class="page-head">
          <div class="eyebrow">MISTAKES</div>
          <h1>错题本</h1>
          <p class="sub">做错的题会自动进来。遮住答案重做一遍，写一句错因，再标记“已掌握”——把错题本刷薄就是提分。</p>
        </div>

        ${linkedTask && linkedDate ? `
          <div class="checkin-card ${taskDone ? 'done' : ''}" style="margin-top:0;margin-bottom:12px">
            <span class="checkin-stamp">${icon(taskDone ? 'check' : 'refresh', 24, 2.2)}</span>
            <div class="checkin-text">
              <strong>${taskDone ? '今日复盘任务已完成' : '今日复盘任务'}</strong>
              <span>${all.length ? `共 ${all.length} 道错题，其中 ${todoCount} 道未掌握。优先回看未掌握的题，遮住答案自己再做一遍。` : '错题本还是空的：今天做错的题会自动收进来。'}</span>
            </div>
            ${taskDone
              ? '<span class="chip green">已完成</span>'
              : `<button class="btn primary sm" type="button" data-act="complete-review">标记复盘完成</button>`}
          </div>` : ''}

        <div class="pills" id="wb-pills">
          ${FILTERS.map(f => {
            const count = f.key === 'all' ? all.length : f.key === 'todo' ? todoCount : f.key === 'mastered' ? masteredCount : all.filter(i => i.kind === f.key).length;
            return `<button type="button" class="pill ${filter === f.key ? 'active' : ''}" data-filter="${f.key}">${f.label} <span class="n">${count}</span></button>`;
          }).join('')}
        </div>

        <div class="sec-head">
          <div>
            <h2>${FILTERS.find(f => f.key === filter)?.label || '全部'}错题</h2>
            <div class="sec-sub">共 ${all.length} 道 · 未掌握 ${todoCount} · 已掌握 ${masteredCount}</div>
          </div>
          ${masteredCount && filter !== 'mastered' ? `<button class="btn ghost xs" type="button" data-act="clear-mastered">清空已掌握（${masteredCount}）</button>` : ''}
        </div>

        ${list.length ? `<div id="wb-list">${list.map(itemHtml).join('')}</div>` : emptyState(
          filter === 'all' ? '还没有错题' : '这个分类下没有错题',
          filter === 'all' ? '去做一组听力或阅读，答错的题会自动出现在这里。' : '换个筛选条件看看。',
          filter === 'all' ? '<a class="btn primary sm" href="#/papers">去真题题库</a>' : '<button class="btn soft sm" type="button" data-filter="all">看全部错题</button>'
        )}
        ${sourceNote()}
      </div>`;
  }

  root.onclick = async (e) => {
    const fl = e.target.closest('[data-filter]');
    if (fl) {
      filter = fl.dataset.filter;
      paint();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const actEl = e.target.closest('[data-act]');
    if (!actEl) return;
    const act = actEl.dataset.act;
    if (act === 'complete-review') {
      const res = completeLinkedTask(linkedTask, linkedDate);
      if (res) toast('今日复盘任务已完成 ✓', 'success');
      paint();
    } else if (act === 'master' || act === 'unmaster') {
      updateWrong(actEl.dataset.id, { mastered: act === 'master' });
      toast(act === 'master' ? '已标记为掌握' : '已移回未掌握', 'success');
      paint();
    } else if (act === 'delete') {
      const ok = await confirmDialog({ title: '删除错题', body: '确定从错题本删除这道题吗？', okText: '删除', danger: true });
      if (!ok) return;
      removeWrong(actEl.dataset.id);
      toast('已删除');
      paint();
    } else if (act === 'clear-mastered') {
      const n = wrongList().filter(i => i.mastered).length;
      const ok = await confirmDialog({ title: '清空已掌握', body: `确定删除 ${n} 道已标记“掌握”的错题吗？未掌握的题会保留。`, okText: '清空', danger: true });
      if (!ok) return;
      for (const i of wrongList().filter(i => i.mastered)) removeWrong(i.id);
      toast(`已清空 ${n} 道已掌握错题`);
      paint();
    }
  };

  root.oninput = (e) => {
    const input = e.target.closest('[data-note]');
    if (!input) return;
    const id = input.dataset.note;
    clearTimeout(noteTimers[id]);
    noteTimers[id] = setTimeout(() => {
      updateWrong(id, { note: input.value.trim() });
    }, 400);
  };

  paint();

  window.__cet6Cleanup = () => {
    Object.values(noteTimers).forEach(clearTimeout);
    root.querySelectorAll('[data-note]').forEach(el => {
      updateWrong(el.dataset.note, { note: el.value.trim() });
    });
  };
}
