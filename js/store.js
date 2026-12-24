/**
 * 本地数据层：localStorage 持久化 + 学习记录 / 打卡 / SRS / 错题本 / 导入导出
 * 所有数据只保存在当前浏览器；API Key 仅存本地，导出时会自动剔除。
 */
import {
  DEFAULT_SETTINGS, getDailyPlan, addDays, diffDays, calcStreak, calcLongestStreak,
} from './planner.js';

export const STORAGE_KEY = 'cet6_shangan_v1';
export const STATE_VERSION = 1;

export function localDateStr(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function defaultState() {
  return {
    version: STATE_VERSION,
    settings: { ...DEFAULT_SETTINGS },
    daily: {},
    vocab: {},
    stories: {},
    reading: {},
    listening: {},
    wrongbook: {},
    drafts: {},
    sessions: [],
    meta: { createdAt: new Date().toISOString(), lastOpenedAt: new Date().toISOString() },
  };
}

function normalize(raw) {
  const base = defaultState();
  if (!raw || typeof raw !== 'object') return base;
  const out = {
    ...base,
    ...raw,
    settings: { ...DEFAULT_SETTINGS, ...(raw.settings && typeof raw.settings === 'object' ? raw.settings : {}) },
    daily: raw.daily && typeof raw.daily === 'object' ? raw.daily : {},
    vocab: raw.vocab && typeof raw.vocab === 'object' ? raw.vocab : {},
    stories: raw.stories && typeof raw.stories === 'object' ? raw.stories : {},
    reading: raw.reading && typeof raw.reading === 'object' ? raw.reading : {},
    listening: raw.listening && typeof raw.listening === 'object' ? raw.listening : {},
    wrongbook: raw.wrongbook && typeof raw.wrongbook === 'object' ? raw.wrongbook : {},
    drafts: raw.drafts && typeof raw.drafts === 'object' ? raw.drafts : {},
    sessions: Array.isArray(raw.sessions) ? raw.sessions.filter(x => x && typeof x === 'object') : [],
    meta: { ...base.meta, ...(raw.meta && typeof raw.meta === 'object' ? raw.meta : {}) },
  };
  return out;
}

function readStorage() {
  try {
    const txt = localStorage.getItem(STORAGE_KEY);
    if (!txt) return defaultState();
    return normalize(JSON.parse(txt));
  } catch (e) {
    console.warn('读取本地数据失败，使用空数据', e);
    return defaultState();
  }
}

export const state = readStorage();
state.meta = { ...(state.meta || {}), lastOpenedAt: new Date().toISOString() };

let saveTimer = null;
export function saveState(immediate = false) {
  const write = () => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      console.warn('保存本地数据失败（可能是存储空间不足或隐私模式）', e);
    }
  };
  if (immediate) {
    clearTimeout(saveTimer);
    saveTimer = null;
    write();
  } else {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(write, 80);
  }
}

// ---------------------------------------------------------------------------
// 设置
// ---------------------------------------------------------------------------
export function updateSettings(patch) {
  Object.assign(state.settings, patch);
  saveState();
  return state.settings;
}

// ---------------------------------------------------------------------------
// 每日任务 / 打卡
// ---------------------------------------------------------------------------
export function getDay(dateStr) {
  if (!state.daily[dateStr]) {
    state.daily[dateStr] = { done: {}, checkedIn: false, mode: null, checkedAt: null, manual: false };
  }
  return state.daily[dateStr];
}

export function isTaskDone(dateStr, taskId) {
  return Boolean(state.daily[dateStr]?.done?.[taskId]);
}

export function getDayMinutes(dateStr) {
  const d = state.daily[dateStr];
  if (!d?.done) return 0;
  return Object.values(d.done).reduce((a, x) => a + (Number(x?.m) || 0), 0);
}

/**
 * 完成/取消任务。返回 { day, autoCheckIn: 'standard'|'minimum'|null }
 */
export function toggleTask(dateStr, task, forceDone = null) {
  const day = getDay(dateStr);
  const want = forceDone === null ? !day.done[task.id] : forceDone;
  const wasChecked = day.checkedIn;
  if (want) {
    day.done[task.id] = { m: task.minutes || 0, title: task.title || '', at: new Date().toISOString() };
  } else {
    delete day.done[task.id];
    if (day.checkedIn && Object.keys(day.done).length === 0) {
      day.checkedIn = false;
      day.mode = null;
      day.checkedAt = null;
      day.manual = false;
    }
  }
  let autoCheckIn = null;
  if (want) autoCheckIn = maybeAutoCheckIn(dateStr, wasChecked);
  saveState();
  return { day, autoCheckIn };
}

/** 所有必做任务完成 → 标准打卡；保底任务完成 → 保底打卡（不覆盖已有打卡） */
export function maybeAutoCheckIn(dateStr, wasChecked = state.daily[dateStr]?.checkedIn) {
  const day = getDay(dateStr);
  const plan = getDailyPlan(dateStr, state.settings);
  if (!plan.tasks.length) return null;
  const stdAll = plan.tasks.every(t => day.done[t.id]);
  const minAll = plan.minimumTasks.length > 0 && plan.minimumTasks.every(t => day.done[t.id]);
  if (stdAll) {
    if (!wasChecked || day.mode !== 'standard') {
      day.checkedIn = true;
      day.mode = 'standard';
      day.checkedAt = new Date().toISOString();
      day.manual = false;
    }
    return 'standard';
  }
  if (minAll && !day.checkedIn) {
    day.checkedIn = true;
    day.mode = 'minimum';
    day.checkedAt = new Date().toISOString();
    day.manual = false;
    return 'minimum';
  }
  return null;
}

export function manualCheckIn(dateStr, mode = 'manual') {
  const day = getDay(dateStr);
  day.checkedIn = true;
  day.mode = mode;
  day.manual = true;
  day.checkedAt = new Date().toISOString();
  saveState();
  return day;
}

/** 取消某天打卡（任务完成记录保留） */
export function cancelCheckIn(dateStr) {
  const day = getDay(dateStr);
  day.checkedIn = false;
  day.mode = null;
  day.checkedAt = null;
  day.manual = false;
  saveState();
  return day;
}

export function setDayMode(dateStr, mode) {
  const day = getDay(dateStr);
  day.mode = mode;
  saveState();
  return day;
}

/** 从练习页的 ?task=&date= 回写任务完成状态 */
export function completeLinkedTask(taskId, dateStr) {
  if (!taskId || !dateStr) return null;
  if (dateStr > localDateStr()) return null; // 未来日期只能预览，不能提前完成任务
  const plan = getDailyPlan(dateStr, state.settings);
  const task = plan.tasks.find(t => t.id === taskId);
  if (!task) return null;
  const res = toggleTask(dateStr, task, true);
  return { task, ...res };
}

export function streakInfo(todayStr = localDateStr()) {
  const streak = calcStreak(state.daily, todayStr);
  const longest = calcLongestStreak(state.daily);
  const totalDays = Object.values(state.daily).filter(d => d?.checkedIn).length;
  return { streak, longest, totalDays };
}

// ---------------------------------------------------------------------------
// 单词 SRS（间隔重复）
// ---------------------------------------------------------------------------
export function wordKey(src, word) {
  return `${src}|${String(word).toLowerCase()}`;
}

export function newWordRecord(dateStr = localDateStr()) {
  return {
    seen: 0, ease: 2.5, interval: 0, due: dateStr,
    correct: 0, wrong: 0, fuzzy: 0, last: null, masteredAt: null,
  };
}

export function getWordRecord(src, word) {
  const key = wordKey(src, word);
  if (!state.vocab[key]) state.vocab[key] = newWordRecord();
  return state.vocab[key];
}

export function isMastered(rec) {
  return Boolean(rec && rec.interval >= 21);
}

/**
 * quality: 'known' | 'fuzzy' | 'forgot'
 * known:  间隔 × 2.5（首次 1 天）→ 1, 3, 8, 20, 50；≥21 天视为已掌握
 * fuzzy:  明天再见；forgot: 今天稍后再见
 */
export function gradeWord(src, word, quality, dateStr = localDateStr()) {
  const rec = getWordRecord(src, word);
  const now = new Date().toISOString();
  rec.seen = (rec.seen || 0) + 1;
  rec.last = now;
  rec.lastQuality = quality;
  const wasMastered = isMastered(rec);
  if (quality === 'known') {
    rec.correct = (rec.correct || 0) + 1;
    rec.ease = Math.min(3.0, (rec.ease || 2.5) + 0.08);
    if (!rec.interval || rec.interval < 1) rec.interval = 1;
    else rec.interval = Math.max(rec.interval + 1, Math.round(rec.interval * rec.ease));
    rec.due = addDays(dateStr, rec.interval);
  } else if (quality === 'fuzzy') {
    rec.fuzzy = (rec.fuzzy || 0) + 1;
    rec.ease = Math.max(1.3, (rec.ease || 2.5) - 0.15);
    rec.interval = 1;
    rec.due = addDays(dateStr, 1);
  } else {
    rec.wrong = (rec.wrong || 0) + 1;
    rec.ease = Math.max(1.3, (rec.ease || 2.5) - 0.2);
    rec.interval = 0;
    rec.due = dateStr;
    rec.masteredAt = null;
  }
  if (isMastered(rec) && !rec.masteredAt) rec.masteredAt = now;
  if (!isMastered(rec) && wasMastered) rec.masteredAt = null;
  saveState();
  return rec;
}

export function vocabStats(src, allWordsCount = 0, todayStr = localDateStr()) {
  const prefix = src + '|';
  let seen = 0, mastered = 0, due = 0, reviewDue = 0;
  for (const [k, rec] of Object.entries(state.vocab)) {
    if (!k.startsWith(prefix)) continue;
    if (rec.seen > 0) seen++;
    if (rec.seen > 0 && rec.due <= todayStr) {
      due++;
      if (rec.interval > 0) reviewDue++;
    }
    if (isMastered(rec)) mastered++;
  }
  return { seen, mastered, due, reviewDue, newCount: Math.max(0, allWordsCount - seen), total: allWordsCount };
}

/** 按计划选出今日单词队列：先到期复习，再新词；review 模式只复习（若无到期则取少量新词兜底） */
export function buildVocabQueue(src, words, nNew, mode, todayStr = localDateStr()) {
  const prefix = src + '|';
  const due = [];
  const fresh = [];
  for (const w of words) {
    const key = prefix + w.w.toLowerCase();
    const rec = state.vocab[key];
    if (rec && rec.seen > 0) {
      if (rec.due <= todayStr) due.push(w);
    } else {
      fresh.push(w);
    }
  }
  // 到期队列：越早到期越优先
  due.sort((a, b) => (state.vocab[prefix + a.w.toLowerCase()].due || '').localeCompare(state.vocab[prefix + b.w.toLowerCase()].due || ''));
  const wantNew = mode === 'review' ? 0 : Math.max(0, nNew || 0);
  let queue = [...due, ...fresh.slice(0, wantNew)];
  if (mode === 'review' && queue.length === 0) queue = fresh.slice(0, Math.min(10, nNew || 10));
  return queue.map(w => ({ ...w, _src: src }));
}

// ---------------------------------------------------------------------------
// 单词故事
// ---------------------------------------------------------------------------
export function getStoryRecord(id) {
  return state.stories[id] || null;
}

export function isStoryDone(id) {
  return Boolean(state.stories[id] && state.stories[id].done);
}

export function markStoryDone(id, payload = {}) {
  const prev = state.stories[id] || {};
  state.stories[id] = {
    ...prev,
    ...payload,
    done: true,
    completedAt: new Date().toISOString(),
    attempts: (prev.attempts || 0) + 1,
  };
  saveState();
  return state.stories[id];
}

export function storyDoneCount() {
  return Object.values(state.stories).filter(s => s && s.done).length;
}

// ---------------------------------------------------------------------------
// 错题本
// ---------------------------------------------------------------------------
export function addWrong(item) {
  const id = item.id;
  const now = new Date().toISOString();
  const prev = state.wrongbook[id];
  state.wrongbook[id] = {
    ...prev,
    ...item,
    id,
    note: prev?.note || item.note || '',
    mastered: item.mastered ?? false,
    createdAt: prev?.createdAt || now,
    updatedAt: now,
    attempts: (prev?.attempts || 0) + 1,
  };
  saveState();
  return state.wrongbook[id];
}

export function updateWrong(id, patch) {
  if (!state.wrongbook[id]) return;
  Object.assign(state.wrongbook[id], patch);
  if (patch.mastered === true) state.wrongbook[id].masteredAt = new Date().toISOString();
  if (patch.mastered === false) state.wrongbook[id].masteredAt = null;
  saveState();
}

export function removeWrong(id) {
  delete state.wrongbook[id];
  saveState();
}

export function wrongList() {
  return Object.values(state.wrongbook).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
}

// ---------------------------------------------------------------------------
// 练习记录
// ---------------------------------------------------------------------------
export function addSession(session) {
  const item = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    at: new Date().toISOString(),
    date: localDateStr(),
    ...session,
  };
  state.sessions.unshift(item);
  if (state.sessions.length > 400) state.sessions.length = 400;
  saveState();
  return item;
}

// ---------------------------------------------------------------------------
// 写译草稿
// ---------------------------------------------------------------------------
export function getDraft(key) {
  return state.drafts[key]?.text || '';
}

export function saveDraft(key, text) {
  if (!text || !text.trim()) {
    delete state.drafts[key];
  } else {
    state.drafts[key] = { text, updatedAt: new Date().toISOString() };
  }
  saveState();
  return state.drafts[key];
}

// ---------------------------------------------------------------------------
// 导入 / 导出 / 重置
// ---------------------------------------------------------------------------
export function exportData() {
  const copy = JSON.parse(JSON.stringify(state));
  copy.exportedAt = new Date().toISOString();
  copy.app = '六级上岸';
  // 安全：API Key 不进入备份文件
  if (copy.settings) copy.settings.deepseekKey = '';
  copy.settings = { ...copy.settings };
  return JSON.stringify(copy, null, 1);
}

export function importData(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new Error('文件不是有效的 JSON');
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('备份文件格式不正确');
  if (raw.version && Number(raw.version) > STATE_VERSION) throw new Error('备份来自更新版本的应用，当前版本无法导入');
  if (!raw.daily && !raw.vocab && !raw.settings) throw new Error('没有找到可导入的学习数据');
  const keepKey = state.settings.deepseekKey || '';
  const merged = normalize(raw);
  // 导入备份不改动本机原有的 DeepSeek Key（备份文件中即使带有 Key 字段也忽略）
  merged.settings.deepseekKey = keepKey;
  merged.meta = { ...merged.meta, lastOpenedAt: new Date().toISOString() };
  for (const k of Object.keys(state)) delete state[k];
  Object.assign(state, merged);
  saveState(true);
  return { days: Object.keys(state.daily).length, sessions: state.sessions.length };
}

export function resetProgress() {
  const keepKey = state.settings.deepseekKey || '';
  const fresh = defaultState();
  fresh.settings.deepseekKey = keepKey;
  for (const k of Object.keys(state)) delete state[k];
  Object.assign(state, fresh);
  saveState(true);
}

// ---------------------------------------------------------------------------
// 统计派生
// ---------------------------------------------------------------------------
export function totalMinutes() {
  return Object.values(state.daily).reduce((sum, d) => sum + (d?.checkedIn ? getDayMinutesFor(d) : 0), 0);
}

function getDayMinutesFor(d) {
  if (!d?.done) return 0;
  return Object.values(d.done).reduce((a, x) => a + (Number(x?.m) || 0), 0);
}

export function totalCompletedMinutes() {
  return Object.values(state.daily).reduce((sum, d) => sum + getDayMinutesFor(d), 0);
}

export function accuracySummary() {
  const byKind = {};
  let correct = 0, total = 0;
  for (const s of state.sessions) {
    if (!s || !s.total) continue;
    const k = s.kind || 'other';
    byKind[k] = byKind[k] || { correct: 0, total: 0, count: 0 };
    byKind[k].correct += Number(s.correct) || 0;
    byKind[k].total += Number(s.total) || 0;
    byKind[k].count++;
    correct += Number(s.correct) || 0;
    total += Number(s.total) || 0;
  }
  return { byKind, correct, total, rate: total ? Math.round(correct / total * 100) : null };
}

export function daysBetweenSinceStart(todayStr = localDateStr()) {
  return diffDays(state.settings.startDate || '2026-12-22', todayStr) + 1;
}
