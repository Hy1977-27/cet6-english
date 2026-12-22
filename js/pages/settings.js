/**
 * 设置：考试路线（双轨一键切换）、关键日期、数据备份导入导出、DeepSeek Key（仅本地）、重置。
 * 路由：#/settings
 */
import {
  DEFAULT_SETTINGS, diffDays, getExamInfo, shortDate,
} from '../planner.js';
import {
  state, localDateStr, updateSettings, exportData, importData, resetProgress,
} from '../store.js';
import {
  esc, icon, toast, confirmDialog, refreshShell, sourceNote, pageHead,
} from '../ui.js';

function isDateStr(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

function daysUntil(dateStr, today) {
  return diffDays(today, dateStr);
}

export async function render(root, params) {
  refreshShell();
  const today = localDateStr();
  let showKey = false;

  function paint() {
    const s = state.settings;
    const info = getExamInfo(s);
    const scoreDiff = daysUntil(s.scoreDate || '2027-02-26', today);
    const examDiff = daysUntil(info.examDate, today);
    const nextDiff = info.nextExam ? daysUntil(info.nextExam.date, today) : null;
    const stats = {
      days: Object.values(state.daily).filter(d => d?.checkedIn).length,
      sessions: (state.sessions || []).length,
      wrong: Object.keys(state.wrongbook || {}).length,
      words: Object.values(state.vocab || {}).filter(r => r?.seen > 0).length,
      drafts: Object.values(state.drafts || {}).filter(d => d?.text?.trim()).length,
    };
    const keySet = Boolean(s.deepseekKey);

    root.innerHTML = `
      <div class="page">
        ${pageHead({
          eyebrow: 'SETTINGS',
          title: '设置',
          sub: '所有设置与学习数据只保存在当前浏览器；换设备前记得导出备份。',
        })}

        <!-- 考试路线 -->
        <div class="set-card">
          <h2>${icon('flag', 19)} 考试路线（双轨制）</h2>
          <p class="set-desc">2027 年 2 月 26 日前后查到四级成绩后，按结果一键切换。平时先按默认路线走，不耽误打基础。</p>
          <div class="radio-cards" id="track-cards">
            <label class="radio-card">
              <input type="radio" name="track" value="cet6" ${s.track !== 'cet4' ? 'checked' : ''}>
              <span class="radio-dot"></span>
              <span class="rc-body">
                <strong>六级直通（默认）</strong>
                <span>四级 ≥ 425 分：2026.12–2027.02 打基础，3–4 月六级专项，5 月真题复盘，6 月 12 日考六级。</span>
              </span>
            </label>
            <label class="radio-card">
              <input type="radio" name="track" value="cet4" ${s.track === 'cet4' ? 'checked' : ''}>
              <span class="radio-dot"></span>
              <span class="rc-body">
                <strong>四级保底（六级顺延）</strong>
                <span>四级 &lt; 425 分：3–4 月四级冲刺，6 月 12 日先考四级，六级顺延到 ${esc(s.dec6Date || '2027-12-11')}。单词换成四级核心词，真题降维训练（正确率 50% 即达标）。</span>
              </span>
            </label>
          </div>
          <div class="muted-box mt-12">
            当前：<b>${esc(info.trackName)}</b> · ${esc(info.examName)} ${esc(info.examDate)}${examDiff >= 0 ? `（还有 ${examDiff} 天）` : '（已过）'}
            ${s.track === 'cet4' && info.nextExam ? ` · 六级顺延 ${esc(info.nextExam.date)}${nextDiff >= 0 ? `（还有 ${nextDiff} 天）` : ''}` : ''}
            · 距四级出分日 ${esc(s.scoreDate || '2027-02-26')}${scoreDiff > 0 ? `还有 ${scoreDiff} 天` : scoreDiff === 0 ? '就是今天' : `已过 ${-scoreDiff} 天`}
          </div>
        </div>

        <!-- 关键日期 -->
        <div class="set-card">
          <h2>${icon('calendar', 19)} 关键日期</h2>
          <p class="set-desc">考试日期暂按历年 6 月第二个周六预计，官方公布后在这里改成准确日期即可，所有倒计时和每日任务会同步更新。</p>
          <div class="set-grid">
            <div class="field">
              <label class="field-label" for="set-start">计划开始日（Day 1）</label>
              <input class="input" type="date" id="set-start" value="${esc(s.startDate || DEFAULT_SETTINGS.startDate)}">
            </div>
            <div class="field">
              <label class="field-label" for="set-score">四级出分日</label>
              <input class="input" type="date" id="set-score" value="${esc(s.scoreDate || DEFAULT_SETTINGS.scoreDate)}">
            </div>
            <div class="field">
              <label class="field-label" for="set-exam6">六级考试日</label>
              <input class="input" type="date" id="set-exam6" value="${esc(s.exam6Date || DEFAULT_SETTINGS.exam6Date)}">
            </div>
            <div class="field">
              <label class="field-label" for="set-exam4">四级考试日</label>
              <input class="input" type="date" id="set-exam4" value="${esc(s.exam4Date || DEFAULT_SETTINGS.exam4Date)}">
            </div>
            <div class="field">
              <label class="field-label" for="set-dec6">六级顺延考试日（四级保底用）</label>
              <input class="input" type="date" id="set-dec6" value="${esc(s.dec6Date || DEFAULT_SETTINGS.dec6Date)}">
            </div>
          </div>
          <div class="set-actions">
            <button class="btn primary sm" type="button" data-act="save-dates">${icon('check', 15)} 保存日期</button>
            <button class="btn ghost sm" type="button" data-act="reset-dates">恢复默认日期</button>
          </div>
        </div>

        <!-- 数据备份 -->
        <div class="set-card">
          <h2>${icon('download', 19)} 数据备份与迁移</h2>
          <p class="set-desc">学习记录保存在当前浏览器（清除浏览器数据/换手机前请务必导出）。备份包含打卡、错题本、单词进度、草稿和练习记录；<b>不包含 DeepSeek Key</b>。</p>
          <div class="kv">
            <b>当前数据</b><span>打卡 ${stats.days} 天 · 练习记录 ${stats.sessions} 条 · 错题 ${stats.wrong} 道 · 学过单词 ${stats.words} 个 · 草稿 ${stats.drafts} 篇</span>
          </div>
          <div class="set-actions">
            <button class="btn primary sm" type="button" data-act="export">${icon('download', 15)} 导出备份（JSON）</button>
            <button class="btn soft sm" type="button" data-act="import">${icon('upload', 15)} 导入备份</button>
            <input class="file-input-hidden" type="file" id="import-file" accept="application/json,.json">
          </div>
        </div>

        <!-- DeepSeek Key -->
        <div class="set-card">
          <h2>${icon('sparkles', 19)} DeepSeek API Key（AI 批改 · 第二版）</h2>
          <p class="set-desc">用于后续版本的写作/翻译 AI 批改。Key 只保存在这台设备的浏览器本地存储（localStorage），不会上传到本项目服务器，也不会写进导出的备份文件。</p>
          <div class="field">
            <label class="field-label" for="ds-key">API Key</label>
            <input class="input" type="${showKey ? 'text' : 'password'}" id="ds-key" value="${esc(s.deepseekKey || '')}" placeholder="sk-..." autocomplete="off" spellcheck="false">
            <div class="field-hint"><span class="key-status ${keySet ? '' : 'off'}">${keySet ? '● 已保存在本机浏览器' : '○ 尚未填写（不影响第一版全部功能）'}</span></div>
          </div>
          <div class="set-actions">
            <button class="btn primary sm" type="button" data-act="save-key">保存 Key</button>
            <button class="btn ghost sm" type="button" data-act="toggle-key">${showKey ? '隐藏 Key' : '显示 Key'}</button>
            <button class="btn ghost sm" type="button" data-act="clear-key">清除 Key</button>
          </div>
        </div>

        <!-- 危险区 -->
        <div class="set-card danger-zone">
          <h2>${icon('trash', 19)} 清空学习进度</h2>
          <p class="set-desc">清空打卡、错题本、单词进度、草稿、练习记录并恢复默认设置（保留 DeepSeek Key）。建议先导出备份。</p>
          <div class="set-actions">
            <button class="btn danger sm" type="button" data-act="reset">清空全部学习进度</button>
          </div>
        </div>

        <!-- 使用说明 -->
        <div class="set-card">
          <h2>${icon('info', 19)} 安装到桌面与离线使用</h2>
          <ul class="stack small muted" style="line-height:1.8">
            <li><b>华为手机：</b>用浏览器打开本页 → 菜单（⋮）→「添加到桌面 / 添加到主屏幕」，之后从桌面图标打开。</li>
            <li><b>电脑：</b>Chrome / Edge 地址栏右侧的安装图标，或菜单 →「安装 六级上岸」。</li>
            <li><b>离线：</b>联网打开过一次后，应用壳、题库、词库和写译素材会缓存到本机；听力音频首次播放某组后才会缓存该组，离线也能重听。</li>
            <li><b>更新：</b>有新版本时刷新页面即可；若没变化，关闭标签页重新打开。</li>
            <li><b>每日任务 Markdown：</b>项目 <code>每日任务/</code> 文件夹里有和本工具完全一致的 Day 1–173 任务清单，可打印或放进笔记软件。</li>
          </ul>
          <div class="btn-row mt-12">
            <a class="btn ghost sm" href="#/plan">查看全程计划</a>
            <a class="btn ghost sm" href="#/papers">真题题库</a>
          </div>
        </div>
        ${sourceNote()}
      </div>`;
  }

  root.onchange = async (e) => {
    // 路线切换
    if (e.target.name === 'track') {
      const want = e.target.value === 'cet4' ? 'cet4' : 'cet6';
      if (want === state.settings.track) return;
      if (want === 'cet4') {
        const ok = await confirmDialog({
          title: '切换到四级保底路线？',
          body: `切换后：3–4 月单词改为四级核心词，真题用六级材料降维训练（正确率 50% 达标）；2027-06-12 先考四级，六级顺延到 ${state.settings.dec6Date || '2027-12-11'}。每日任务与每日 Markdown 以设置里的路线为准。`,
          okText: '切换路线',
        });
        if (!ok) { paint(); return; }
      } else {
        const ok = await confirmDialog({
          title: '切换回六级直通路线？',
          body: '切换后：按 2027-06-12 六级考试安排每日任务；已有的打卡、错题本和单词进度都会保留。',
          okText: '切换路线',
        });
        if (!ok) { paint(); return; }
      }
      updateSettings({ track: want });
      refreshShell();
      toast(want === 'cet4' ? '已切换到四级保底路线' : '已切换到六级直通路线', 'success');
      paint();
      return;
    }
    // 导入文件
    if (e.target.id === 'import-file') {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        await doImport(text);
      } catch (err) {
        toast('导入失败：' + (err?.message || err), 'error', 3600);
      }
      e.target.value = '';
    }
  };

  async function doImport(text) {
    let raw;
    try { raw = JSON.parse(text); } catch (_) { throw new Error('文件不是有效的 JSON'); }
    const d = raw.daily ? Object.values(raw.daily).filter(x => x?.checkedIn).length : 0;
    const w = raw.wrongbook ? Object.keys(raw.wrongbook).length : 0;
    const ok = await confirmDialog({
      title: '导入备份',
      body: `备份文件包含：打卡约 ${d} 天、错题 ${w} 道，导出于 ${raw.exportedAt ? String(raw.exportedAt).slice(0, 10) : '未知日期'}。导入会覆盖当前设备上的学习数据（DeepSeek Key 保留）。确定继续吗？`,
      okText: '覆盖并导入',
      danger: true,
    });
    if (!ok) return;
    const res = importData(text);
    refreshShell();
    toast(`导入成功：${res.days} 天记录、${res.sessions} 条练习`, 'success');
    paint();
  }

  function downloadText(filename, text) {
    const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  root.onclick = async (e) => {
    const actEl = e.target.closest('[data-act]');
    if (!actEl) return;
    const act = actEl.dataset.act;
    const s = state.settings;
    if (act === 'save-dates') {
      const startDate = root.querySelector('#set-start').value;
      const scoreDate = root.querySelector('#set-score').value;
      const exam6Date = root.querySelector('#set-exam6').value;
      const exam4Date = root.querySelector('#set-exam4').value;
      const dec6Date = root.querySelector('#set-dec6').value;
      for (const [label, v] of [['开始日', startDate], ['出分日', scoreDate], ['六级考试日', exam6Date], ['四级考试日', exam4Date], ['六级顺延日', dec6Date]]) {
        if (!isDateStr(v)) { toast(`${label}不是有效日期`, 'error'); return; }
      }
      if (exam6Date <= startDate || exam4Date <= startDate) { toast('考试日期必须晚于计划开始日', 'error'); return; }
      if (exam6Date > dec6Date) { toast('六级顺延考试日应晚于 6 月考试日', 'error'); return; }
      if (scoreDate < '2027-01-01' || scoreDate > exam4Date) { toast('出分日应在 2027 年 1 月 1 日至考试日之间', 'error'); return; }
      updateSettings({ startDate, scoreDate, exam6Date, exam4Date, dec6Date });
      refreshShell();
      toast('日期已保存，倒计时与每日任务已同步', 'success');
      paint();
    } else if (act === 'reset-dates') {
      const ok = await confirmDialog({ title: '恢复默认日期', body: '将把开始日与各考试日恢复为默认：开始 2026-12-22，出分 2027-02-26，六级/四级 2027-06-12，六级顺延 2027-12-11。', okText: '恢复默认' });
      if (!ok) return;
      updateSettings({
        startDate: DEFAULT_SETTINGS.startDate, scoreDate: DEFAULT_SETTINGS.scoreDate,
        exam6Date: DEFAULT_SETTINGS.exam6Date, exam4Date: DEFAULT_SETTINGS.exam4Date,
        dec6Date: DEFAULT_SETTINGS.dec6Date,
      });
      refreshShell();
      toast('已恢复默认日期', 'success');
      paint();
    } else if (act === 'export') {
      const filename = `六级上岸-备份-${localDateStr()}.json`;
      downloadText(filename, exportData());
      toast('备份已导出（不含 DeepSeek Key）', 'success');
    } else if (act === 'import') {
      root.querySelector('#import-file')?.click();
    } else if (act === 'save-key') {
      const val = (root.querySelector('#ds-key')?.value || '').trim();
      if (val && !/^sk-[A-Za-z0-9_\-]{8,}$/.test(val)) {
        const ok = await confirmDialog({ title: 'Key 格式看起来不太像', body: 'DeepSeek API Key 通常以 sk- 开头。仍要保存当前内容吗？', okText: '仍然保存' });
        if (!ok) return;
      }
      updateSettings({ deepseekKey: val });
      toast(val ? 'DeepSeek Key 已保存在本机浏览器' : 'Key 已清空', 'success');
      paint();
    } else if (act === 'toggle-key') {
      showKey = !showKey;
      paint();
    } else if (act === 'clear-key') {
      if (!state.settings.deepseekKey) { toast('当前没有保存 Key'); return; }
      const ok = await confirmDialog({ title: '清除 DeepSeek Key', body: '将删除保存在本机浏览器里的 API Key。学习数据不受影响。', okText: '清除', danger: true });
      if (!ok) return;
      updateSettings({ deepseekKey: '' });
      toast('已清除 Key');
      paint();
    } else if (act === 'reset') {
      const ok = await confirmDialog({
        title: '清空全部学习进度？',
        body: '打卡记录、错题本、单词进度、草稿、练习记录都会被删除，且无法恢复（建议先导出备份）。DeepSeek Key 会保留。',
        okText: '确认清空',
        danger: true,
      });
      if (!ok) return;
      resetProgress();
      refreshShell();
      toast('已清空学习进度', 'success');
      paint();
    }
  };

  paint();
}
