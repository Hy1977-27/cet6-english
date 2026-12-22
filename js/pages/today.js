/**
 * 今日任务页：当日计划、打卡、补做、10 分钟保底、考前/考后视图。
 */
import {
  getDailyPlan, addDays, diffDays, shortDate, weekdayCN, PAPER_INFO,
} from '../planner.js';
import {
  state, localDateStr, toggleTask, manualCheckIn, cancelCheckIn, streakInfo,
  getDayMinutes, totalCompletedMinutes,
} from '../store.js';
import {
  esc, icon, KIND_ICON, toast, confirmDialog, sourceNote, refreshShell,
} from '../ui.js';

const WEEK_FULL = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function longDateCN(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return `${y}年${m}月${d}日`;
}

function validDate(str) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str || '')) return false;
  const [y, m, d] = str.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

function taskBadges(t) {
  const out = [];
  if (t.min) out.push('<span class="chip">10 分钟保底</span>');
  if (t.kind === 'listening') {
    const info = PAPER_INFO[t.exam] || {};
    if (info.noAudio) out.push('<span class="chip coral">暂无音频</span>');
    else if (info.fullAudio) out.push('<span class="chip blue">整段音频</span>');
  }
  return out.length ? `<div class="chips mt-8">${out.join('')}</div>` : '';
}

function taskCard(t, { done, disabled, showBadges = true }) {
  const link = t.route
    ? `<a class="task-title" href="${t.route}">${esc(t.title)}</a>`
    : `<span class="task-title">${esc(t.title)}</span>`;
  return `
    <article class="task ${done ? 'done' : ''}" data-task-id="${esc(t.id)}">
      <span class="task-icon k-${esc(t.kind)}">${icon(KIND_ICON[t.kind] || 'reading', 21)}</span>
      <div class="task-body">
        ${link}
        <p class="task-detail">${esc(t.detail || '')}</p>
        ${showBadges ? taskBadges(t) : ''}
      </div>
      <div class="task-meta">
        <span class="task-min">${t.minutes} 分钟</span>
        <button class="task-check" type="button" data-check="${esc(t.id)}"
          aria-label="${done ? '取消完成' : '标记完成'}" ${disabled ? 'disabled title="未到当天，不能提前打卡"' : ''}>
          ${icon('check', 15, 2.4)}
        </button>
      </div>
    </article>`;
}

function statCells(streak, totalDays, minutes) {
  return `
    <div class="hero-stats">
      <div class="hero-stat"><strong>${streak.streak}</strong><span>连续打卡（天）</span></div>
      <div class="hero-stat"><strong>${streak.totalDays}</strong><span>累计打卡（天）</span></div>
      <div class="hero-stat"><strong>${minutes}</strong><span>累计学习（分钟）</span></div>
    </div>`;
}

function dateNav(viewDate, todayStr, minDate, maxDate) {
  const prev = addDays(viewDate, -1);
  const next = addDays(viewDate, 1);
  return `
    <div class="date-nav">
      ${viewDate > minDate
        ? `<a class="pill" href="#/today?date=${prev}">${icon('left', 14)} 前一天</a>`
        : `<span class="pill" style="opacity:.4">${icon('left', 14)} 前一天</span>`}
      <span class="date-nav-mid">${shortDate(viewDate)} · ${weekdayCN(viewDate)}</span>
      ${viewDate !== todayStr ? `<a class="pill" href="#/today">回到今天</a>` : '<span class="pill" style="opacity:.4">今天</span>'}
      ${viewDate < maxDate
        ? `<a class="pill" href="#/today?date=${next}">后一天 ${icon('right', 14)}</a>`
        : `<span class="pill" style="opacity:.4">后一天 ${icon('right', 14)}</span>`}
    </div>`;
}

function learnHero(plan, viewDate, todayStr, streak, minutes, doneCount, doneMin) {
  const pct = plan.tasks.length ? Math.round(doneCount / plan.tasks.length * 100) : 0;
  const totalDays = diffDays(state.settings.startDate || '2026-12-22', plan.examDate) + 1;
  const tag = viewDate === todayStr ? '今天' : viewDate < todayStr ? '补做' : '预览';
  const trackLine = plan.track === 'cet4'
    ? `四级保底路线 · 六级顺延至 ${plan.nextExam?.date ? longDateCN(plan.nextExam.date) : '2027年12月'}`
    : `六级直通 · ${plan.weekday}，按自己的节奏来`;
  return `
    <section class="hero">
      <div class="hero-top">
        <div class="hero-date">${shortDate(viewDate)} · ${plan.weekday}
          <span class="hero-day">DAY ${plan.day}${totalDays ? ' / ' + totalDays : ''}</span>
          ${tag !== '今天' ? `<span class="chip dark">${tag}</span>` : ''}
        </div>
        <span class="chip dark">阶段${plan.phase} · ${esc(plan.phaseName)}</span>
      </div>
      <h2>${esc(plan.phaseShort)}</h2>
      <p class="hero-focus">${esc(plan.phaseFocus)}</p>
      <div class="hero-count">
        <span>距 ${esc(plan.examLabel)} 考试</span>
        <b>${plan.daysToExam}</b>
        <span>天</span>
      </div>
      <div class="hero-progress">
        <div class="hero-bar"><i style="width:${pct}%"></i></div>
        <small>
          <span>今日 ${doneCount}/${plan.tasks.length} 项 · ${doneMin}/${plan.totalMinutes} 分钟</span>
          <span>${pct}%</span>
        </small>
      </div>
      ${statCells(streak, null, minutes)}
      <div class="hero-exam-card">${esc(trackLine)}</div>
      <div class="hero-links">
        <a href="#/plan">${icon('calendar', 14)} 全程计划</a>
        <a href="#/stats">${icon('chart', 14)} 数据面板</a>
        <a href="#/wrongbook">${icon('refresh', 14)} 错题本</a>
      </div>
    </section>`;
}

function preHero(plan, todayStr, streak, minutes) {
  const startDate = state.settings.startDate || '2026-12-22';
  const days = diffDays(todayStr, startDate);
  return `
    <section class="hero">
      <div class="hero-top">
        <div class="hero-date">${shortDate(todayStr)} · ${weekdayCN(todayStr)} <span class="hero-day">准备阶段</span></div>
        <span class="chip dark">Day 1 · ${shortDate(startDate)}</span>
      </div>
      <h2>计划 ${days > 0 ? `还有 ${days} 天开始` : '即将开始'}</h2>
      <p class="hero-focus">先把工具装进手机桌面，准备好耳机和一点好奇心。</p>
      <div class="hero-count"><span>距 Day 1</span><b>${Math.max(0, days)}</b><span>天</span></div>
      ${statCells(streak, null, minutes)}
      <div class="hero-links">
        <a href="#/plan">${icon('calendar', 14)} 看看全程计划</a>
        <a href="#/vocab?src=cet6&n=10&mode=daily">${icon('book', 14)} 先背 10 个词热身</a>
      </div>
    </section>`;
}

function examHero(plan, streak, minutes) {
  const examName = plan.examName;
  return `
    <section class="hero">
      <div class="hero-top">
        <div class="hero-date">${longDateCN(plan.examDate)} · ${plan.weekday} <span class="hero-day">考试日</span></div>
        <span class="chip dark">${esc(plan.examLabel)}</span>
      </div>
      <h2>今天上考场，沉着应考</h2>
      <p class="hero-focus">${examName}笔试 · 按准考证时间提前到场；证件、耳机、电池、2B 铅笔和黑色签字笔再检查一遍。</p>
      ${statCells(streak, null, minutes)}
      <div class="hero-exam-card">
        <b>考前 30 分钟：</b>关掉手机闹钟、调好耳机音量；深呼吸，先做会做的题。写作先花 2 分钟列提纲，听力开始前快速扫选项。
      </div>
      <div class="hero-links">
        <a href="#/wrongbook">${icon('refresh', 14)} 考前错题速览</a>
        <a href="#/plan">${icon('calendar', 14)} 回看这一程</a>
      </div>
    </section>`;
}

function postHero(plan, streak, minutes) {
  return `
    <section class="hero">
      <div class="hero-top">
        <div class="hero-date">${shortDate(plan.date)} · ${plan.weekday} <span class="hero-day">考后</span></div>
        <span class="chip dark">辛苦啦</span>
      </div>
      <h2>这一程已经走完，先休息一下</h2>
      <p class="hero-focus">无论结果如何，坚持到考场的你已经赢过大多数人。</p>
      ${statCells(streak, null, minutes)}
      <div class="hero-exam-card">
        ${plan.nextExam ? `六级顺延安排在 ${longDateCN(plan.nextExam.date)}；先把四级这一仗打完。` : '等成绩的这段时间，可以偶尔翻翻错题和单词，保持一点手感。'}
      </div>
      <div class="hero-links">
        <a href="#/stats">${icon('chart', 14)} 回看学习数据</a>
        <a href="#/wrongbook">${icon('refresh', 14)} 错题本</a>
      </div>
    </section>`;
}

function checkinCard(plan, viewDate, todayStr) {
  if (plan.status !== 'learn') return '';
  const day = state.daily[viewDate];
  const checked = Boolean(day?.checkedIn);
  const isFuture = viewDate > todayStr;
  const modeText = day?.mode === 'standard' ? '标准完成' : day?.mode === 'minimum' ? '10 分钟保底' : '手动打卡';
  if (checked) {
    return `
      <div class="checkin-card done">
        <span class="checkin-stamp">${icon('check', 26, 2.4)}</span>
        <div class="checkin-text">
          <strong>已打卡 · ${modeText}</strong>
          <span>${day.checkedAt ? fmtTime(day.checkedAt) + ' 记录' : ''}${day.manual ? '；手动打卡' : '；完成任务自动记录'}。${plan.tasks.length ? `今日 ${Object.keys(day.done || {}).length}/${plan.tasks.length} 项任务完成。` : ''}</span>
        </div>
        <button class="btn ghost sm" type="button" data-act="cancel-checkin">取消打卡</button>
      </div>`;
  }
  if (isFuture) {
    return `
      <div class="checkin-card">
        <span class="checkin-stamp">${icon('calendar', 22)}</span>
        <div class="checkin-text">
          <strong>未来的计划</strong>
          <span>可以先预览任务；到当天再完成和打卡，避免提前“刷”记录。</span>
        </div>
      </div>`;
  }
  return `
    <div class="checkin-card">
      <span class="checkin-stamp">${icon('flag', 22)}</span>
      <div class="checkin-text">
        <strong>${viewDate === todayStr ? '今天还没打卡' : '这一天还没打卡'}</strong>
        <span>完成全部任务自动标准打卡；只完成 10 分钟保底也会自动打卡；也可以手动打卡。</span>
      </div>
      <button class="btn primary sm" type="button" data-act="manual-checkin">手动打卡</button>
    </div>`;
}

function fmtTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function learnBody(plan, viewDate, todayStr) {
  const day = state.daily[viewDate];
  const doneCount = plan.tasks.filter(t => day?.done?.[t.id]).length;
  const isFuture = viewDate > todayStr;
  const minTask = plan.minimumTasks[0];
  const notes = [...(plan.notes || [])];
  if (isFuture) notes.push('这是未来的计划预览：可以提前看任务，但当天才能打卡。');
  if (viewDate < todayStr) notes.push('补做/补看：任务按原日期记录，完成后会算在当天。');

  const banners = notes.map(n => `<div class="banner teal"><span class="b-icon">${icon('info', 17)}</span><span>${esc(n)}</span></div>`).join('');

  const minNote = minTask && minTask.minRoute
    ? `<div class="minimum-note">
        <b>太忙？只做 10 分钟保底也算打卡。</b><br>
        ${esc(minTask.title)} · ${esc(minTask.detail)}
        <a class="link-btn" href="${minTask.minRoute}">开始保底 →</a>
      </div>`
    : '';

  const tasks = plan.tasks.map(t => taskCard(t, {
    done: Boolean(day?.done?.[t.id]),
    disabled: isFuture,
  })).join('');

  const next = addDays(viewDate, 1);
  let tomorrow = '';
  if (next <= plan.examDate) {
    const np = getDailyPlan(next, state.settings);
    if (np.status === 'exam') {
      tomorrow = `<div class="tomorrow">${icon('flag', 16)} <span>明天就是考试日，今晚早点睡。</span></div>`;
    } else if (np.tasks.length) {
      const titles = np.tasks.slice(0, 2).map(t => t.title).join('、');
      tomorrow = `<div class="tomorrow">${icon('calendar', 16)}
        <span>明天（${shortDate(next)} ${np.weekday}）：${esc(titles)}${np.tasks.length > 2 ? ` 等 ${np.tasks.length} 项` : ''}，约 ${np.totalMinutes} 分钟。</span>
        <a href="#/today?date=${next}">预览</a></div>`;
    }
  }

  return `
    ${banners ? `<div class="today-banners">${banners}</div>` : ''}
    <div class="sec-head">
      <div>
        <h2>今日任务</h2>
        <div class="sec-sub">共 ${plan.tasks.length} 项 · 约 ${plan.totalMinutes} 分钟${plan.minimumMinutes ? ` · 保底 ${plan.minimumMinutes} 分钟` : ''}</div>
      </div>
      <span class="chip ${doneCount === plan.tasks.length ? 'green' : ''}">${doneCount}/${plan.tasks.length} 完成</span>
    </div>
    ${minNote}
    <div class="task-list">${tasks}</div>
    ${checkinCard(plan, viewDate, todayStr)}
    ${tomorrow}`;
}

function examBody(plan) {
  const checklist = '准考证、身份证、学生证、2B 铅笔、黑色签字笔、橡皮、耳机与备用电池、手表（无声）、考场路线';
  return `
    <div class="card">
      <div class="card-title">${icon('checklist', 19)} 出门前清单</div>
      <div class="chips mt-12">
        ${checklist.split('、').map(x => `<span class="chip">${esc(x)}</span>`).join('')}
      </div>
    </div>
    <div class="card">
      <div class="card-title">${icon('info', 19)} 考场节奏</div>
      <ul class="stack mt-12 small muted">
        <li>写作：先审题 + 列 3 段提纲，再动笔；开头句照抄题目要求。</li>
        <li>听力：播放前快速扫选项，边听边标记；没听清就放过，别影响下一题。</li>
        <li>阅读：先做仔细阅读，再信息匹配，最后选词填空；控制单题时间。</li>
        <li>翻译：先保证主干和时态，再补修饰；不会的词用简单词替换。</li>
      </ul>
    </div>
    ${sourceNote()}`;
}

export async function render(root, params) {
  refreshShell();
  const todayStr = localDateStr();
  const requested = params.get('date');
  const viewDate = validDate(requested) ? requested : todayStr;
  const plan = getDailyPlan(viewDate, state.settings);
  const minDate = state.settings.startDate || '2026-12-22';
  const maxDate = plan.examDate;
  const streak = streakInfo(todayStr);
  const minutes = totalCompletedMinutes();

  let hero = '';
  let body = '';

  if (plan.status === 'pre') {
    hero = preHero(plan, todayStr, streak, minutes);
    const preview = getDailyPlan(minDate, state.settings);
    body = `
      <div class="card">
        <div class="card-title">${icon('calendar', 19)} 开始前准备</div>
        <ul class="stack mt-12 small muted">
          <li>把本页添加到手机桌面（浏览器菜单 → 添加到主屏幕），每天点开就能学。</li>
          <li>准备一副能听清的耳机；工作日用 10–20 分钟碎片时间，周末再加量。</li>
          <li>先浏览一遍「全程计划」，知道每个阶段在做什么，不用一次记住。</li>
        </ul>
        <div class="btn-row mt-12">
          <a class="btn primary sm" href="#/plan">查看全程计划</a>
          <a class="btn soft sm" href="#/vocab?src=cet6&n=10&mode=daily">先背 10 个词</a>
        </div>
      </div>
      <div class="sec-head">
        <div><h2>Day 1 预览</h2><div class="sec-sub">${shortDate(minDate)} · ${weekdayCN(minDate)} · 约 ${preview.totalMinutes} 分钟</div></div>
      </div>
      <div class="task-list">${preview.tasks.map(t => taskCard(t, { done: false, disabled: true })).join('')}</div>
      ${sourceNote()}`;
  } else if (plan.status === 'exam') {
    hero = examHero(plan, streak, minutes);
    body = examBody(plan);
  } else if (plan.status === 'post') {
    hero = postHero(plan, streak, minutes);
    body = `
      <div class="card">
        <div class="card-title">${icon('star', 19)} 这一程的数据</div>
        <div class="finish-stats">
          <div><b>${streak.totalDays}</b><span>累计打卡</span></div>
          <div><b>${streak.longest}</b><span>最长连续</span></div>
          <div><b>${minutes}</b><span>学习分钟</span></div>
        </div>
        <div class="btn-row mt-12">
          <a class="btn soft sm" href="#/stats">打开数据面板</a>
          <a class="btn ghost sm" href="#/settings">调整下一阶段</a>
        </div>
      </div>
      ${sourceNote()}`;
  } else {
    hero = learnHero(plan, viewDate, todayStr, streak, minutes,
      plan.tasks.filter(t => state.daily[viewDate]?.done?.[t.id]).length,
      getDayMinutes(viewDate));
    body = learnBody(plan, viewDate, todayStr);
  }

  root.innerHTML = `
    <div class="page">
      ${dateNav(viewDate, todayStr, minDate, maxDate)}
      ${hero}
      ${body}
    </div>`;

  const repaint = async () => {
    const y = window.scrollY;
    await render(root, params);
    window.scrollTo(0, y);
  };

  root.onclick = async (e) => {
    const check = e.target.closest('[data-check]');
    if (check) {
      const task = plan.tasks.find(t => t.id === check.dataset.check);
      if (!task || viewDate > todayStr) return;
      const was = Boolean(state.daily[viewDate]?.checkedIn);
      const prevMode = state.daily[viewDate]?.mode;
      const res = toggleTask(viewDate, task);
      const now = Boolean(state.daily[viewDate]?.checkedIn);
      if (now && !was) {
        toast(res.autoCheckIn === 'minimum' ? '10 分钟保底完成，已自动打卡' : '今日任务全部完成，已自动打卡 🎉', 'success');
      } else if (now && was && prevMode === 'minimum' && state.daily[viewDate]?.mode === 'standard') {
        toast('已升级为标准打卡', 'success');
      } else if (!now && was) {
        toast('已取消打卡');
      } else if (res.day?.done?.[task.id]) {
        toast('已完成：' + task.title);
      } else {
        toast('已取消完成');
      }
      refreshShell();
      await repaint();
      return;
    }

    const act = e.target.closest('[data-act]');
    if (!act) return;
    if (act.dataset.act === 'manual-checkin') {
      if (viewDate > todayStr) return;
      const ok = await confirmDialog({
        title: '手动打卡',
        body: '手动打卡会记录今天已完成学习，但任务清单可能还有未完成项。确定打卡吗？',
        okText: '打卡',
      });
      if (!ok) return;
      manualCheckIn(viewDate, 'manual');
      toast('已手动打卡', 'success');
      refreshShell();
      await repaint();
    } else if (act.dataset.act === 'cancel-checkin') {
      const ok = await confirmDialog({
        title: '取消打卡',
        body: '取消后，今天已完成的任务记录会保留，但连续打卡天数会重新计算。确定取消吗？',
        okText: '取消打卡',
        danger: true,
      });
      if (!ok) return;
      cancelCheckIn(viewDate);
      toast('已取消打卡');
      refreshShell();
      await repaint();
    }
  };
}
