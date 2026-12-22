/**
 * 学习数据面板：连续打卡、学习时长、掌握词数、正确率曲线、近 14 天时长柱状图、
 * 12 周打卡热力图、分题型正确率、最近练习记录。
 * 路由：#/stats
 */
import { addDays, weekdayIndex, shortDate, diffDays } from '../planner.js';
import {
  state, localDateStr, streakInfo, getDayMinutes, totalCompletedMinutes, vocabStats, accuracySummary,
} from '../store.js';
import {
  esc, icon, getWords, loadingHtml, errorHtml, refreshShell, chipForKind, KIND_LABEL, sourceNote,
} from '../ui.js';

const KIND_ORDER = [
  ['vocab', '单词'], ['listening', '听力'], ['cloze', '选词填空'], ['matching', '信息匹配'],
  ['sectionC', '仔细阅读'],
];

function barChart(series) {
  const W = 560, H = 190, L = 30, R = 8, T = 16, B = 26;
  const pw = W - L - R, ph = H - T - B;
  const rawMax = Math.max(10, ...series.map(d => d.minutes || 0));
  const max = rawMax <= 30 ? 30 : rawMax <= 60 ? 60 : rawMax <= 90 ? 90 : Math.ceil(rawMax / 30) * 30;
  const step = pw / series.length;
  const y = v => T + ph - (v / max) * ph;
  const grid = [0, max / 2, max].map(v => `
    <line x1="${L}" y1="${y(v)}" x2="${W - R}" y2="${y(v)}" stroke="#e8e2d6" stroke-width="1"/>
    <text x="${L - 6}" y="${y(v) + 3}" font-size="10" fill="#8f9994" text-anchor="end">${v}</text>`).join('');
  const bars = series.map((d, i) => {
    const x = L + i * step + step * 0.18;
    const w = step * 0.64;
    const m = d.minutes || 0;
    const h = m > 0 ? Math.max(2, (m / max) * ph) : 0;
    const isToday = d.isToday;
    return `
      <rect x="${x.toFixed(1)}" y="${(y(m)).toFixed(1)}" width="${w.toFixed(1)}" height="${(y(0) - y(m)).toFixed(1)}" rx="4"
        fill="${isToday ? '#d8683a' : (m >= 45 ? '#0f5f58' : '#4ba89a')}" opacity="${m > 0 ? 1 : 0}">
        <title>${d.date}：${m} 分钟${d.checked ? ' · 已打卡' : ''}</title></rect>
      ${isToday && m === 0 ? `<rect x="${x.toFixed(1)}" y="${(y(0) - 3).toFixed(1)}" width="${w.toFixed(1)}" height="3" rx="1.5" fill="#d8683a" opacity=".5"><title>${d.date}：今天还没学习</title></rect>` : ''}
      ${m > 0 ? `<text x="${(x + w / 2).toFixed(1)}" y="${(y(m) - 4).toFixed(1)}" font-size="9.5" fill="#69756f" text-anchor="middle">${m}</text>` : ''}
      <text x="${(x + w / 2).toFixed(1)}" y="${H - 8}" font-size="9.5" fill="${isToday ? '#d8683a' : '#8f9994'}" font-weight="${isToday ? '700' : '400'}" text-anchor="middle">${d.label}</text>`;
  }).join('');
  return `<svg class="bar-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="近 14 天学习分钟柱状图">
    ${grid}${bars}
  </svg>`;
}

function heatmap(todayStr) {
  const cells = [];
  const end = addDays(todayStr, -84);
  const start = addDays(end, -weekdayIndex(end));
  let d = start;
  let guard = 0;
  const todayDow = weekdayIndex(todayStr);
  const endDate = addDays(todayStr, 6 - todayDow);
  while (d <= endDate && guard < 200) {
    if (d > todayStr) {
      cells.push('<i data-empty="1" style="background:transparent" aria-hidden="true"></i>');
    } else {
      const day = state.daily[d];
      const m = getDayMinutes(d);
      const checked = Boolean(day?.checkedIn);
      let level = 0;
      if (m > 0 || checked) level = m >= 45 ? 4 : m >= 30 ? 3 : m >= 15 ? 2 : 1;
      cells.push(`<i data-l="${level}" title="${shortDate(d)}：${m} 分钟${checked ? ' · 已打卡' : ''}"></i>`);
    }
    d = addDays(d, 1);
    guard++;
  }
  return `<div class="heatmap-wrap"><div class="heatmap">${cells.join('')}</div></div>
    <div class="heat-legend"><span>少</span><i style="background:#efeae0"></i><i style="background:#cfe7e1"></i><i style="background:#92cdc2"></i><i style="background:#42a294"></i><i style="background:#0f5f58"></i><span>多</span></div>`;
}

function accChart(points) {
  const W = 560, H = 176, L = 34, R = 12, T = 14, B = 26;
  const pw = W - L - R, ph = H - T - B;
  if (points.length < 2) {
    return `<div class="empty" style="padding:22px 0 12px">
      <p>${points.length === 1 ? '再完成 1 次判分练习，就能看到正确率变化曲线。' : '完成一次听力或阅读判分后，这里会记录正确率变化。'}</p>
    </div>`;
  }
  const y = r => T + ph - r * ph;
  const grid = [0, 0.5, 1].map(v => `
    <line x1="${L}" y1="${y(v)}" x2="${W - R}" y2="${y(v)}" stroke="#e8e2d6" stroke-width="1" ${v === 0.5 ? 'stroke-dasharray="3 3"' : ''}/>
    <text x="${L - 6}" y="${y(v) + 3}" font-size="10" fill="#8f9994" text-anchor="end">${Math.round(v * 100)}%</text>`).join('');
  const step = pw / (points.length - 1);
  const pts = points.map((p, i) => ({ x: L + i * step, y: y(p.rate), ...p }));
  const poly = pts.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const area = `${L},${y(0)} ${poly} ${W - R},${y(0)}`;
  const dots = pts.map((p, i) => {
    const showLabel = points.length <= 8 || i === 0 || i === points.length - 1 || i % Math.ceil(points.length / 6) === 0;
    return `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4" fill="#fffdf8" stroke="#0f5f58" stroke-width="2.2">
        <title>${esc(p.label)}：${Math.round(p.rate * 100)}%（${p.correct}/${p.total}）</title></circle>
      ${showLabel ? `<text x="${p.x.toFixed(1)}" y="${H - 8}" font-size="9.5" fill="#8f9994" text-anchor="middle">${esc(p.short)}</text>` : ''}
      ${showLabel ? `<text x="${p.x.toFixed(1)}" y="${(p.y - 9).toFixed(1)}" font-size="10" font-weight="700" fill="#0f5f58" text-anchor="middle">${Math.round(p.rate * 100)}%</text>` : ''}`;
  }).join('');
  return `<svg class="acc-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="正确率变化曲线">
    ${grid}
    <polygon points="${area}" fill="#147a6f" opacity=".08"/>
    <polyline points="${poly}" fill="none" stroke="#147a6f" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>
    ${dots}
  </svg>`;
}

export async function render(root, params) {
  refreshShell();
  root.innerHTML = loadingHtml('正在统计学习数据…');
  let w6, w4;
  try {
    [w6, w4] = await Promise.all([getWords('cet6'), getWords('cet4')]);
  } catch (err) {
    root.innerHTML = errorHtml(err);
    return;
  }
  const today = localDateStr();
  const streak = streakInfo(today);
  const minutes = totalCompletedMinutes();
  const v6 = vocabStats('cet6', w6.length, today);
  const v4 = vocabStats('cet4', w4.length, today);
  const sessions = state.sessions || [];
  const scored = sessions.filter(s => Number(s.total) > 0);
  const acc = accuracySummary();
  const judged = scored.filter(s => s.kind !== 'vocab');
  const judgedCorrect = judged.reduce((a, s) => a + (Number(s.correct) || 0), 0);
  const judgedTotal = judged.reduce((a, s) => a + (Number(s.total) || 0), 0);
  const masteredTotal = v6.mastered + v4.mastered;
  const learnedTotal = v6.seen + v4.seen;

  // 近 14 天
  const series = [];
  for (let i = 13; i >= 0; i--) {
    const d = addDays(today, -i);
    const [_y, m, dd] = d.split('-').map(Number);
    series.push({
      date: d, minutes: getDayMinutes(d), checked: Boolean(state.daily[d]?.checkedIn),
      label: `${m}/${dd}`, isToday: d === today,
    });
  }
  const total14 = series.reduce((a, d) => a + d.minutes, 0);
  const active14 = series.filter(d => d.minutes > 0 || d.checked).length;

  // 正确率趋势（最近 20 次判分练习，不含单词）
  const trend = judged.slice(0, 20).reverse().map(s => ({
    rate: Math.max(0, Math.min(1, (Number(s.correct) || 0) / (Number(s.total) || 1))),
    correct: s.correct, total: s.total,
    label: `${s.title || KIND_LABEL[s.kind] || s.kind}（${s.date || ''}）`,
    short: (s.date || '').slice(5).replace('-', '/'),
  }));

  // 分项统计
  const kindStats = {};
  for (const s of sessions) {
    if (!s || !(Number(s.total) > 0)) continue;
    const k = s.kind || 'other';
    kindStats[k] = kindStats[k] || { correct: 0, total: 0, count: 0 };
    kindStats[k].correct += Number(s.correct) || 0;
    kindStats[k].total += Number(s.total) || 0;
    kindStats[k].count++;
  }

  const hasAny = streak.totalDays > 0 || sessions.length > 0 || learnedTotal > 0;

  if (!hasAny) {
    root.innerHTML = `
      <div class="page">
        <div class="page-head">
          <div class="eyebrow">PROGRESS</div>
          <h1>学习数据</h1>
          <p class="sub">连续打卡、学习时长、掌握词数、正确率曲线都会在这里慢慢长出来。</p>
        </div>
        <div class="card">
          <div class="empty">
            <div class="empty-icon">${icon('chart', 26)}</div>
            <h3>还没有学习记录</h3>
            <p>从今天的任务或 10 分钟保底开始。完成第一个任务后，这里就会出现第一格热力图。</p>
            <a class="btn primary" href="#/today">去今日任务</a>
          </div>
        </div>
        ${sourceNote()}
      </div>`;
    return;
  }

  const skillsHtml = KIND_ORDER.filter(([k]) => kindStats[k]).map(([k, name]) => {
    const st = kindStats[k];
    const pct = st.total ? Math.round(st.correct / st.total * 100) : 0;
    return `<div class="skill-row">
      <span class="sk-name">${name}</span>
      <span class="sk-bar"><i style="width:${pct}%"></i></span>
      <span class="sk-val">${pct}% · ${st.correct}/${st.total}（${st.count} 次）</span>
    </div>`;
  }).join('');

  const recent = sessions.slice(0, 10).map(s => {
    const d = new Date(s.at || s.date);
    const when = Number.isNaN(d.getTime()) ? (s.date || '') : `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    return `<div class="record-item">
      <span class="rec-kind">${chipForKind(s.kind === 'vocab' ? 'vocab' : s.kind)}</span>
      <span class="rec-main" title="${esc(s.title || '')}">${esc(s.title || KIND_LABEL[s.kind] || '练习')}</span>
      <span class="rec-score">${s.total ? `${s.correct}/${s.total}` : ''}</span>
      <span class="rec-date">${esc(when)}</span>
    </div>`;
  }).join('');

  const remaining = streakInfo(today).streak;
  root.innerHTML = `
    <div class="page">
      <div class="page-head">
        <div class="eyebrow">PROGRESS</div>
        <h1>学习数据</h1>
        <p class="sub">不是比谁学得久，而是看自己有没有一直在走。连续打卡、正确率和掌握词数，都是给坚持的反馈。</p>
      </div>

      <div class="stats-grid">
        <div class="stat-card teal">
          <div class="s-label">${icon('flame', 15)} 连续打卡</div>
          <div class="s-value">${streak.streak}<small>天</small></div>
          <div class="s-foot">最长连续 ${streak.longest} 天</div>
        </div>
        <div class="stat-card">
          <div class="s-label">${icon('calendar', 15)} 累计打卡 / 学习</div>
          <div class="s-value">${streak.totalDays}<small>天</small></div>
          <div class="s-foot">共 ${minutes} 分钟${minutes ? ` · 约 ${(minutes / 60).toFixed(1)} 小时` : ''}</div>
        </div>
        <div class="stat-card">
          <div class="s-label">${icon('book', 15)} 已掌握单词</div>
          <div class="s-value">${masteredTotal}<small>词</small></div>
          <div class="s-foot">已学 ${learnedTotal} 词（六级 ${v6.mastered} · 四级 ${v4.mastered}）</div>
        </div>
        <div class="stat-card coral">
          <div class="s-label">${icon('target', 15)} 判分练习正确率</div>
          <div class="s-value">${judgedTotal ? Math.round(judgedCorrect / judgedTotal * 100) : '—'}${judgedTotal ? '<small>%</small>' : ''}</div>
          <div class="s-foot">${judged.length} 次判分 · ${judgedCorrect}/${judgedTotal}${acc.total ? ` · 含单词 ${acc.rate}%` : ''}</div>
        </div>
      </div>

      <div class="two-col mt-12">
        <div class="chart-card">
          <div class="chart-head">
            <h3>近 14 天学习时长（分钟）</h3>
            <span>合计 ${total14} 分钟 · 学习 ${active14}/14 天</span>
          </div>
          ${barChart(series)}
          <p class="tiny faint mt-8">橙色为今天；深绿色为 45 分钟以上的高产日。工作日 10–20 分钟也点亮一格。</p>
        </div>
        <div class="chart-card">
          <div class="chart-head">
            <h3>打卡热力图 · 最近 12 周</h3>
            <span>已打卡 ${streak.totalDays} 天</span>
          </div>
          ${heatmap(today)}
          <p class="tiny faint mt-8">每格代表一天，越深表示当天学习时间越长。目标不是全深色，而是少断档。</p>
        </div>
      </div>

      <div class="two-col mt-12">
        <div class="chart-card">
          <div class="chart-head">
            <h3>正确率曲线</h3>
            <span>最近 ${trend.length} 次判分练习（不含单词）</span>
          </div>
          ${accChart(trend)}
        </div>
        <div class="chart-card">
          <div class="chart-head">
            <h3>分题型正确率</h3>
            <span>全部练习累计</span>
          </div>
          ${skillsHtml || '<div class="empty" style="padding:20px 0"><p>完成听力或阅读后，这里会按题型汇总正确率。</p></div>'}
          <div class="sec-head"><div><h2 style="font-size:15px">词库进度</h2></div></div>
          <div class="skill-row">
            <span class="sk-name">六级词</span>
            <span class="sk-bar"><i style="width:${Math.round(v6.seen / w6.length * 100)}%"></i></span>
            <span class="sk-val">已学 ${v6.seen}/${w6.length}</span>
          </div>
          <div class="skill-row">
            <span class="sk-name">四级词</span>
            <span class="sk-bar"><i style="width:${Math.round(v4.seen / w4.length * 100)}%"></i></span>
            <span class="sk-val">已学 ${v4.seen}/${w4.length}</span>
          </div>
        </div>
      </div>

      <div class="chart-card">
        <div class="chart-head">
          <h3>最近练习记录</h3>
          <span>共保存 ${sessions.length} 条（最多保留 400 条）</span>
        </div>
        ${recent || '<div class="empty" style="padding:18px 0"><p>还没有练习记录。</p></div>'}
      </div>
      ${sourceNote()}
    </div>`;
}
