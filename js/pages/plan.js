/**
 * 全程计划页：四个阶段、双轨分支、每周节奏、接下来 7 天预览。
 * 路由：#/plan
 */
import {
  PHASES, START_DATE, addDays, diffDays, getDailyPlan, getPhaseInfo, getExamInfo, shortDate, weekdayCN,
} from '../planner.js';
import { state, localDateStr } from '../store.js';
import { esc, icon, refreshShell, pageHead, sourceNote } from '../ui.js';

const RHYTHM = [
  ['工作日', '当天核心词（6–10 分钟）+ 一个专项小任务（听力一组 / 选词填空 / 信息匹配 / 仔细阅读一篇 / 写作 / 翻译，约 10–15 分钟）。'],
  ['太忙时', '只完成当天第一个单词任务（10 分钟保底）也会自动打卡，连续天数不断。'],
  ['周六', '加量日：六级词 + 听力连听两组 + 仔细阅读（约 50–60 分钟）。'],
  ['周日', '加量 + 复盘：六级词 + 四级保底词 + 写作或翻译 + 错题回看（约 55–70 分钟）。'],
  ['出分后', '2 月 26 日前后查四级：≥425 走「六级直通」；<425 在设置里一键切「四级保底」，单词换四级核心词、真题降维训练。'],
  ['5–6 月', '每周六整套听力模考，周日整套阅读 + 写作；6 月 1–11 日进入冲刺保温，考前两天回到错题与模板。'],
];

export async function render(root, params) {
  refreshShell();
  const today = localDateStr();
  const s = state.settings;
  const startDate = s.startDate || START_DATE;
  const info = getExamInfo(s);
  const totalDays = diffDays(startDate, info.examDate) + 1;
  const curInfo = getPhaseInfo(today, s);
  const phases = PHASES.map((p, i) => {
    const range = p.range;
    const [a, b] = range.includes('–') ? range.split('–').map(x => x.trim()) : ['', ''];
    const inRange = today >= a && today <= b;
    return { ...p, inRange, current: curInfo.status === 'learn' && curInfo.num === p.num || (p.num === 1 && curInfo.status === 'learn' && today < '2027-03-01') };
  });

  // 接下来 7 天（若还没开始，从 Day 1 起）
  const first = today < startDate ? startDate : today;
  const upcoming = [];
  for (let i = 0; i < 7; i++) {
    const d = addDays(first, i);
    if (d > info.examDate) break;
    const pl = getDailyPlan(d, s);
    upcoming.push(pl);
  }

  root.innerHTML = `
    <div class="page">
      ${pageHead({
        eyebrow: 'ROADMAP',
        title: '全程计划',
        sub: `Day 1（${startDate}）到${info.examName}考试日（${info.examDate}），共 ${totalDays} 天。阶段固定，每天的任务按星期几自动排好，也可随时补做或只做 10 分钟保底。`,
        right: `<a class="btn primary sm" href="#/today">${icon('home', 15)} 回今日</a>`,
      })}

      <div class="card">
        <div class="card-title">${icon('flag', 19)} 当前路线：${esc(info.trackName)}</div>
        <div class="overview-exam mt-8">
          <span class="chip">${esc(info.examLabel)} 考试 ${esc(info.examDate)}</span>
          ${info.nextExam ? `<span class="chip coral">六级顺延 ${esc(info.nextExam.date)}</span>` : ''}
          <span class="chip amber">四级出分 ${esc(s.scoreDate || '2027-02-26')}</span>
          ${info.nextExam ? '<span class="chip gray">四级 ≥425 可在设置切回六级直通</span>' : '<span class="chip gray">四级 <425 可在设置切到四级保底</span>'}
        </div>
        <p class="card-sub">${info.nextExam
          ? '当前是四级保底路线：2027 年 3–4 月单词换成四级核心词，六级真题降维训练（正确率 50% 即达标）；6 月 12 日先考四级，六级顺延到 12 月。'
          : '当前是六级直通路线：2027 年 3–4 月六级专项，5 月真题复盘，6 月 1–11 日冲刺模考，6 月 12 日考试。'}</p>
      </div>

      <div class="sec-head">
        <div><h2>四个阶段</h2><div class="sec-sub">${curInfo.status === 'learn' ? `当前：阶段 ${curInfo.num} · ${esc(curInfo.name)}` : curInfo.status === 'pre' ? '尚未开始，先熟悉路线' : curInfo.status === 'exam' ? '今天考试' : '考试已结束'}</div></div>
      </div>
      <div class="phase-list">
        ${phases.map(p => `
          <div class="phase-card ${p.inRange ? 'current' : ''}">
            <span class="phase-num">${p.num}</span>
            <div class="phase-body">
              <h3>${esc(p.name)} ${p.inRange ? '<span class="chip">当前阶段</span>' : ''}</h3>
              <div class="p-range">${esc(p.range.replace(/–/g, ' – '))} · 约 ${esc(p.short)}</div>
              <p>${esc(p.desc)}</p>
              <p class="tiny faint">重点：${esc(p.focus)}</p>
            </div>
          </div>`).join('')}
      </div>

      <div class="sec-head"><div><h2>每周节奏</h2><div class="sec-sub">工作日碎片时间 10–20 分钟，周末加量；任务量会自动随星期几变化</div></div></div>
      <div class="card week-rhythm">
        ${RHYTHM.map(([k, v]) => `<div class="rhythm-row"><b>${esc(k)}</b><span>${esc(v)}</span></div>`).join('')}
      </div>

      <div class="sec-head">
        <div><h2>接下来 7 天</h2><div class="sec-sub">${today < startDate ? '从 Day 1 开始预览' : '每天的任务都由同一套规则生成'}</div></div>
      </div>
      ${upcoming.map(pl => `
        <a class="paper-card" href="${pl.status === 'learn' ? `#/today?date=${pl.date}` : '#/today'}" style="margin-top:9px">
          <div class="paper-card-top">
            <h3>${shortDate(pl.date)} ${pl.weekday}${pl.status === 'learn' ? ` <span class="chip ${pl.isWeekend ? 'amber' : ''}">${pl.isWeekend ? '加量日' : '小任务'}</span>` : ''}</h3>
            <span class="pc-go">${pl.status === 'learn' ? `Day ${pl.day} · ${pl.totalMinutes} 分钟` : esc(pl.phaseName || '')}</span>
          </div>
          ${pl.tasks.length ? `<div class="pc-meta">${pl.tasks.map(t => esc(t.title)).join(' · ')}</div>` : `<div class="pc-meta">${esc(pl.phaseFocus || '')}</div>`}
        </a>`).join('')}

      ${sourceNote()}
    </div>`;
}
