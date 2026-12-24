/**
 * 六级上岸 · 学习计划生成器（浏览器与 Node 共用）
 *
 * 输入：日期字符串 YYYY-MM-DD + settings
 * 输出：当日任务计划（阶段、倒计时、任务清单、10 分钟保底任务）
 *
 * 设计原则
 *  - 阶段固定：① 12/22–2/28 基础夯实；② 3/1–4/30 出分后分支；③ 5/1–5/31 真题复盘；④ 6/1–6/11 冲刺。
 *  - 工作日小任务（约 20 分钟），周末加量（45–65 分钟）；每天都有 10 分钟保底。
 *  - 计划完全由日期决定（同一日期永远得到相同任务），方便生成每日 Markdown。
 *  - 双轨制：track = 'cet6'（六级直通）| 'cet4'（四级保底，六级顺延到 12 月）。
 */

export const APP_NAME = '六级上岸';
export const START_DATE = '2026-12-22';
export const PLAN_LAST_DAY = 172;

export const DEFAULT_SETTINGS = {
  track: 'cet6',
  exam6Date: '2027-06-12',
  exam4Date: '2027-06-12',
  scoreDate: '2027-02-26',
  dec6Date: '2027-12-11',
  startDate: START_DATE,
  dailyMinutes: 60,
  deepseekKey: '',
};

export const PHASES = [
  {
    num: 1, key: 'foundation', name: '基础夯实', range: '2026.12.22 – 2027.02.28',
    short: '打地基 · 养习惯', focus: '核心词 + 听力精听 + 阅读题型 + 四级保底词',
    desc: '每天小步走：背词、听一组听力、做一篇阅读或一段写译；周末加量。先把“每天学 10 分钟”变成习惯。',
  },
  {
    num: 2, key: 'branch', name: '出分分支', range: '2027.03.01 – 2027.04.30',
    short: '六级专项 / 四级冲刺', focus: '按出分结果一键切换路线',
    desc: '2 月 26 日前后查分：四级 ≥425 走“六级直通”；低于 425 切到“四级保底”，6 月先考四级，六级顺延到 12 月。',
  },
  {
    num: 3, key: 'papers', name: '真题复盘', range: '2027.05.01 – 2027.05.31',
    short: '整套真题 + 错题本', focus: '每周一套阅读 + 一套听力，错题必须回看',
    desc: '工作日继续 20 分钟小任务；每周六整套听力、周日整套阅读 + 写作，把错题本刷薄。',
  },
  {
    num: 4, key: 'sprint', name: '冲刺模考', range: '2027.06.01 – 2027.06.11',
    short: '保温 + 模考 + 调整', focus: '周末模考，考前两天回到错题与模板',
    desc: '不学新内容，只做三件事：保持听感、重做错题、默写作文框架和翻译高频表达。',
  },
];

export const AUDIO_PAPERS = [
  'cet6_2024_06_1', 'cet6_2024_06_2', 'cet6_2024_12_1', 'cet6_2024_12_2',
  'cet6_2025_12_1', 'cet6_2025_12_2', 'cet6_2026_06_1',
];

export const READING_PAPERS = [
  'cet6_2024_06_1', 'cet6_2024_06_2', 'cet6_2024_06_3',
  'cet6_2024_12_1', 'cet6_2024_12_2', 'cet6_2024_12_3',
  'cet6_2025_12_1', 'cet6_2025_12_2', 'cet6_2025_12_3',
  'cet6_2026_06_1', 'cet6_2026_06_2', 'cet6_2026_06_3',
];

export const ALL_PAPERS = READING_PAPERS;

export const PAPER_INFO = {
  cet6_2024_06_1: { label: '2024.06 第1套', short: '2024.06·1套', audio: true, fullAudio: false },
  cet6_2024_06_2: { label: '2024.06 第2套', short: '2024.06·2套', audio: true, fullAudio: false },
  cet6_2024_06_3: { label: '2024.06 第3套', short: '2024.06·3套', audio: false, fullAudio: false },
  cet6_2024_12_1: { label: '2024.12 第1套', short: '2024.12·1套', audio: true, fullAudio: false },
  cet6_2024_12_2: { label: '2024.12 第2套', short: '2024.12·2套', audio: true, fullAudio: false },
  cet6_2024_12_3: { label: '2024.12 第3套', short: '2024.12·3套', audio: false, fullAudio: false },
  cet6_2025_12_1: { label: '2025.12 第1套', short: '2025.12·1套', audio: true, fullAudio: false, partialAnswers: true },
  cet6_2025_12_2: { label: '2025.12 第2套', short: '2025.12·2套', audio: true, fullAudio: false },
  cet6_2025_12_3: { label: '2025.12 第3套', short: '2025.12·3套', audio: false, fullAudio: false },
  cet6_2026_06_1: { label: '2026.06 第1套', short: '2026.06·1套', audio: true, fullAudio: true },
  cet6_2026_06_2: { label: '2026.06 第2套', short: '2026.06·2套', audio: false, fullAudio: false, noAudio: true },
  cet6_2026_06_3: { label: '2026.06 第3套', short: '2026.06·3套', audio: false, fullAudio: false },
};

const WEEK_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const PHASE4_PAPER_A = 'cet6_2026_06_2';
const PHASE4_PAPER_B = 'cet6_2026_06_3';

// ---------------------------------------------------------------------------
// 日期工具（全部按本地日历日处理，避免时区偏移）
// ---------------------------------------------------------------------------
export function parseDate(str) {
  const [y, m, d] = String(str).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

export function fmtDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(str, n) {
  const d = parseDate(str);
  d.setDate(d.getDate() + n);
  return fmtDate(d);
}

/** b - a，单位：天 */
export function diffDays(a, b) {
  const A = parseDate(a), B = parseDate(b);
  return Math.round((B - A) / 86400000);
}

export function weekdayIndex(str) {
  return parseDate(str).getDay(); // 0 周日 … 6 周六
}

export function weekdayCN(str) {
  return WEEK_CN[weekdayIndex(str)];
}

export function shortDate(str) {
  const d = parseDate(str);
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

// ---------------------------------------------------------------------------
// 元信息
// ---------------------------------------------------------------------------
export function getExamDate(settings = DEFAULT_SETTINGS) {
  return settings.track === 'cet4' ? (settings.exam4Date || '2027-06-12') : (settings.exam6Date || '2027-06-12');
}

export function getExamInfo(settings = DEFAULT_SETTINGS) {
  if (settings.track === 'cet4') {
    return {
      track: 'cet4', trackName: '四级保底', examName: '四级', examLabel: 'CET-4',
      examDate: settings.exam4Date || '2027-06-12',
      nextExam: { name: '六级（顺延）', date: settings.dec6Date || '2027-12-11' },
    };
  }
  return {
    track: 'cet6', trackName: '六级直通', examName: '六级', examLabel: 'CET-6',
    examDate: settings.exam6Date || '2027-06-12', nextExam: null,
  };
}

/**
 * 返回某天的阶段信息。
 * status: 'pre' | 'learn' | 'exam' | 'post'
 */
export function getPhaseInfo(dateStr, settings = DEFAULT_SETTINGS) {
  const start = settings.startDate || START_DATE;
  const info = getExamInfo(settings);
  const examDate = info.examDate;
  const day = diffDays(start, dateStr) + 1;
  const base = { date: dateStr, day, examDate, ...info };

  if (day < 1) {
    return {
      ...base, status: 'pre', num: 0, key: 'pre', name: '尚未开始', short: '准备阶段',
      focus: '准备好设备与资料，等待 Day 1', daysToExam: diffDays(dateStr, examDate),
      daysToStart: 1 - day, daysToScore: diffDays(dateStr, settings.scoreDate || '2027-02-26'),
    };
  }
  if (dateStr === examDate) {
    return {
      ...base, status: 'exam', num: 5, key: 'exam', name: '考试日', short: '上岸日',
      focus: '沉着应考，正常发挥', daysToExam: 0, isExamDay: true,
    };
  }
  if (dateStr > examDate) {
    return {
      ...base, status: 'post', num: 6, key: 'post', name: '考后调整', short: '考后',
      focus: '好好休息，复盘这一程', daysToExam: diffDays(dateStr, examDate),
    };
  }

  let phase;
  if (dateStr <= '2027-02-28') phase = PHASES[0];
  else if (dateStr <= '2027-04-30') phase = PHASES[1];
  else if (dateStr <= '2027-05-31') phase = PHASES[2];
  else phase = PHASES[3];

  return {
    ...base, status: 'learn', num: phase.num, key: phase.key, name: phase.name,
    short: phase.short, focus: phase.focus, daysToExam: diffDays(dateStr, examDate),
    daysToScore: diffDays(dateStr, settings.scoreDate || '2027-02-26'),
    weekIdx: Math.floor((day - 1) / 7),
  };
}

// ---------------------------------------------------------------------------
// 任务骨架（尚未指定具体试卷）
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// 六级核心词故事计划（24 → 12 → 0）：与 data/stories.json 的 128 篇分组一一对应
// 前 5 天 25 词（24 + 多出的 5 词前移），其后 62 天 24 词；3/1–4/30 每天 12 词；5 月起 0 新词
// ---------------------------------------------------------------------------
export const STORY_START_DATE = '2026-12-24';

export function vocabQuota(dateStr) {
  if (dateStr < STORY_START_DATE) return 20;
  if (dateStr <= '2027-02-28') return diffDays(STORY_START_DATE, dateStr) < 5 ? 25 : 24;
  if (dateStr <= '2027-04-30') return 12;
  return 0;
}

function storyVocab(dateStr, minutes) {
  const n = vocabQuota(dateStr);
  return { type: 'vocab', src: 'cet6', n, minutes: n > 0 ? Math.max(12, minutes) : 8 };
}

function baseVocab(phase, settings, n = 20, minutes = 8) {
  const src = (phase >= 2 && settings.track === 'cet4') ? 'cet4' : 'cet6';
  return { type: 'vocab', src, n, minutes };
}

/**
 * 返回当天的任务骨架列表（不含试卷编号）。
 * 这些骨架也用于计算“这是第几次听力/阅读……”，保证同一日期结果稳定。
 */
export function getTaskTokens(dateStr, settings = DEFAULT_SETTINGS) {
  const info = getPhaseInfo(dateStr, settings);
  if (info.status !== 'learn') return [];
  const dow = weekdayIndex(dateStr);
  const phase = info.num;
  const k = info.day - 162; // Phase 4 专用
  const tokens = [];

  if (phase === 1) {
    if (dow === 1) { // 周一
      tokens.push(storyVocab(dateStr, 8), { type: 'listen', groups: 1, minutes: 10 });
    } else if (dow === 2) { // 周二
      tokens.push(storyVocab(dateStr, 8), { type: 'cloze', minutes: 10 });
    } else if (dow === 3) { // 周三
      tokens.push(storyVocab(dateStr, 8), { type: 'listen', groups: 1, minutes: 10 });
    } else if (dow === 4) { // 周四
      tokens.push(storyVocab(dateStr, 8), { type: 'matching', minutes: 10 });
    } else if (dow === 5) { // 周五
      tokens.push(storyVocab(dateStr, 8), { type: 'translation', minutes: 10 });
    } else if (dow === 6) { // 周六
      tokens.push(storyVocab(dateStr, 10), { type: 'vocab4', src: 'cet4', n: 15, minutes: 8 },
        { type: 'listen', groups: 2, minutes: 25 }, { type: 'sectionC', p: 0, minutes: 15 });
    } else { // 周日
      tokens.push(storyVocab(dateStr, 10), { type: 'vocab4', src: 'cet4', n: 15, minutes: 8 },
        { type: 'writing', minutes: 20 }, { type: 'review', minutes: 10 });
    }
    return tokens;
  }

  if (phase === 2) {
    if (settings.track === 'cet4') {
      // 四级冲刺：单词换成四级核心词，真题降维训练
      tokens.push(...phase2Tokens(true, dow, dateStr));
    } else {
      tokens.push(...phase2Tokens(false, dow, dateStr));
    }
    return tokens;
  }

  if (phase === 3) {
    const isCet4Track = settings.track === 'cet4';
    tokens.push(isCet4Track ? baseVocab(3, settings, 25, 8) : storyVocab(dateStr, 8));
    if (dow === 1) tokens.push({ type: 'listen', groups: 1, minutes: 12 });
    else if (dow === 2) tokens.push({ type: 'cloze', minutes: 12 });
    else if (dow === 3) tokens.push({ type: 'listen', groups: 1, minutes: 12 });
    else if (dow === 4) tokens.push({ type: 'matching', minutes: 12 });
    else if (dow === 5) tokens.push({ type: 'translation', minutes: 12 });
    else if (dow === 6) tokens.push({ type: 'listenFull', minutes: 25 }, { type: 'review', minutes: 15 });
    else tokens.push({ type: 'readingFull', minutes: 30 }, { type: 'writing', minutes: 15 }, { type: 'review', minutes: 10 });
    if (isCet4Track) {
      if (dow === 0) tokens[0].minutes = 8;
      if (dow === 6) { tokens[0].minutes = 10; tokens[0].n = 25; }
    }
    return tokens;
  }

  if (phase === 4) {
    const isCet4Track = settings.track === 'cet4';
    tokens.push(isCet4Track ? baseVocab(4, settings, 20, 8) : storyVocab(dateStr, 8));
    switch (k) {
      case 0: tokens.push({ type: 'listen', groups: 2, minutes: 12 }); break;
      case 1: tokens.push({ type: 'cloze', minutes: 12 }); break;
      case 2: tokens.push({ type: 'writing', minutes: 15 }); break;
      case 3: tokens.push({ type: 'translation', minutes: 12 }); break;
      case 4: tokens.push({ type: 'listenFull', minutes: 25 }, { type: 'sectionC', p: 0, minutes: 15 }, { type: 'review', minutes: 10 }); break;
      case 5: tokens.push({ type: 'readingFull', minutes: 30 }, { type: 'writing', minutes: 15 }); break;
      case 6: tokens.push({ type: 'listen', groups: 2, minutes: 12 }); break;
      case 7: tokens.push({ type: 'matching', minutes: 12 }); break;
      case 8: tokens.push({ type: 'listen', groups: 1, minutes: 12 }); break;
      case 9: tokens.push({ type: 'translation', minutes: 12 }); break;
      case 10: tokens.push({ type: 'checklist', minutes: 4 }, { type: 'review', minutes: 8 }); break;
      default: {
        // 如果用户把考试日改到更晚，继续“冲刺保温”循环
        tokens[0].minutes = 8;
        if (isCet4Track) tokens[0].n = 20;
        if (dow === 6) tokens.push({ type: 'listenFull', minutes: 25 }, { type: 'review', minutes: 15 });
        else if (dow === 0) tokens.push({ type: 'readingFull', minutes: 30 }, { type: 'writing', minutes: 15 });
        else if (dow === 1 || dow === 3) tokens.push({ type: 'listen', groups: 2, minutes: 12 });
        else if (dow === 2) tokens.push({ type: 'cloze', minutes: 12 });
        else if (dow === 4) tokens.push({ type: 'matching', minutes: 12 });
        else tokens.push({ type: 'translation', minutes: 12 });
      }
    }
    if (k === 4 || k === 5) tokens[0].minutes = 10;
    if (!isCet4Track) tokens[0].minutes = 8;
    return tokens;
  }
  return tokens;
}

function phase2Tokens(isCet4, dow, dateStr) {
  // 四级保底路线仍用逐词卡片；六级直通路线用故事配额（3/1–4/30 每天 12 词）
  const mk = (n, m) => (isCet4
    ? { type: 'vocab4', src: 'cet4', n, minutes: m }
    : storyVocab(dateStr, m));
  if (dow === 1) return [mk(25, 10), { type: 'listen', groups: 1, minutes: isCet4 ? 10 : 12 }];
  if (dow === 2) return [mk(20, 8), { type: 'cloze', minutes: isCet4 ? 10 : 12 }];
  if (dow === 3) {
    return isCet4
      ? [mk(25, 10), { type: 'review', minutes: 10 }]
      : [mk(20, 8), { type: 'listen', groups: 1, minutes: 12 }];
  }
  if (dow === 4) return [mk(20, 8), { type: 'matching', minutes: isCet4 ? 10 : 12 }];
  if (dow === 5) return [mk(20, 8), { type: 'translation', minutes: isCet4 ? 10 : 12 }];
  if (dow === 6) {
    return isCet4
      ? [mk(30, 15), { type: 'listen', groups: 2, minutes: 25 }, { type: 'sectionC', p: 0, minutes: 15 }]
      : [mk(25, 10), { type: 'listen', groups: 2, minutes: 25 }, { type: 'sectionC', p: 0, minutes: 15 }];
  }
  return isCet4
    ? [mk(25, 10), { type: 'writing', minutes: 20 }, { type: 'review', minutes: 10 }]
    : [mk(25, 10), { type: 'sectionC', p: 1, minutes: 15 }, { type: 'writing', minutes: 20 }, { type: 'review', minutes: 10 }];
}

// ---------------------------------------------------------------------------
// 序号计算：第几次听力 / 阅读……
// ---------------------------------------------------------------------------
function slotBefore(dateStr, settings, predicate) {
  const start = settings.startDate || START_DATE;
  let count = 0;
  for (let d = start; d < dateStr; d = addDays(d, 1)) {
    const info = getPhaseInfo(d, settings);
    if (info.status !== 'learn') continue;
    const tokens = getTaskTokens(d, settings);
    for (const t of tokens) if (predicate(t)) count++;
  }
  return count;
}

const PARTIAL_LISTENING = new Set(['cet6_2025_12_1']); // 仅 1–15 题有答案，排程只取第 1–4 组
const FULL_AUDIO_PAPERS = AUDIO_PAPERS.filter(id => !PARTIAL_LISTENING.has(id));

function listeningForSlot(n, groups) {
  if (groups >= 2) {
    const paper = AUDIO_PAPERS[Math.floor(n / 4) % AUDIO_PAPERS.length];
    let start = (n % 4) * 2;
    if (PARTIAL_LISTENING.has(paper) && start >= 4) start -= 4; // [5,6]→[1,2]，[7,1]→[3,4]
    const gs = start === 6 ? [7, 1] : [start + 1, start + 2];
    return { paper, groups: gs, firstGroup: gs[0] };
  }
  const paper = AUDIO_PAPERS[Math.floor(n / 7) % AUDIO_PAPERS.length];
  let g = n % 7 + 1;
  if (PARTIAL_LISTENING.has(paper) && g > 4) g = ((g - 1) % 4) + 1; // 7 组循环里只落在 1–4 组
  return { paper, groups: [g], firstGroup: g };
}

function fullListeningPaper(n) {
  // 整套听力模考只用 25 题答案齐全的 6 套：2025.12_2 → 2026.06_1 → 2024.06_1 …
  return FULL_AUDIO_PAPERS[(n + 4) % FULL_AUDIO_PAPERS.length];
}

function stagePaperForReading(phase, dateStr, settings, type) {
  const info = getPhaseInfo(dateStr, settings);
  if (phase === 4) {
    if (type === 'sectionC') return PHASE4_PAPER_A;
    if (type === 'readingFull') return info.day - 162 === 5 ? PHASE4_PAPER_A : PHASE4_PAPER_B;
    if (type === 'matching') return PHASE4_PAPER_B;
    if (type === 'cloze') return PHASE4_PAPER_A;
    if (type === 'writing') return PHASE4_PAPER_A;
    if (type === 'translation') return info.day - 162 === 9 ? PHASE4_PAPER_B : PHASE4_PAPER_A;
  }
  if (phase === 3) return READING_PAPERS[info.weekIdx % READING_PAPERS.length];
  return null;
}

// ---------------------------------------------------------------------------
// 生成当日计划
// ---------------------------------------------------------------------------
const KIND_BY_TYPE = {
  vocab: 'vocab', vocab4: 'vocab', listen: 'listening', listenFull: 'listening', cloze: 'reading',
  matching: 'reading', sectionC: 'reading', readingFull: 'reading', writing: 'writing',
  translation: 'translation', review: 'review', checklist: 'checklist',
};

function taskTitle(type, ctx) {
  const { paperLabel, groups, p } = ctx;
  switch (type) {
    case 'vocab': return ctx.src === 'cet4' ? '四级核心词' : '六级核心词';
    case 'vocab4': return '四级保底词';
    case 'listen': return groups.length === 1
      ? `听力精听 · ${paperLabel} 第 ${groups[0]} 组`
      : `听力连听 · ${paperLabel} 第 ${groups.join('、')} 组`;
    case 'listenFull': return `整套听力模考 · ${paperLabel}`;
    case 'cloze': return `选词填空 · ${paperLabel}`;
    case 'matching': return `信息匹配 · ${paperLabel}`;
    case 'sectionC': return `仔细阅读 · ${paperLabel}${p === 1 ? ' 第二篇' : ' 第一篇'}`;
    case 'readingFull': return `整套阅读模考 · ${paperLabel}`;
    case 'writing': return `写作训练 · ${paperLabel}`;
    case 'translation': return `翻译训练 · ${paperLabel}`;
    case 'review': return '错题回看与复盘';
    case 'checklist': return '考前一天清单';
    default: return '学习任务';
  }
}

function taskDetail(type, ctx) {
  const { src, n, groups, p, phase } = ctx;
  const min = phase >= 2 && ctx.settings.track === 'cet4';
  switch (type) {
    case 'vocab':
    case 'vocab4':
      return `新词 ${n} 个 + 到期复习；先回忆，再翻面看释义`;
    case 'listen':
      return groups.length === 1
        ? '先盲听一遍做题，再对照答案回听定位；可 0.75 倍速'
        : '连续听两组，模拟考场节奏；中间不停顿，听完再对答案';
    case 'listenFull':
      return '25 题整套听力，一次做完再判分；错题自动进错题本';
    case 'cloze':
      return `${min ? '四级保底：用六级真题降维练，对一半即达标。' : ''}先通读全文，再判断词性与搭配`;
    case 'matching':
      return `${min ? '四级保底：用六级真题降维练，对一半即达标。' : ''}先读题干圈关键词，再回段落定位同义替换`;
    case 'sectionC':
      return p === 1 ? '第二篇：先题干后原文，定位转折与观点句' : '第一篇：限时 8 分钟，先题干后原文';
    case 'readingFull':
      return '选词填空 + 信息匹配 + 仔细阅读，限时 40 分钟整体完成';
    case 'writing':
      return '先自己列提纲写 3 段，再看范文对照开头、连接词和论据';
    case 'translation':
      return '先自己翻译，卡住的词先绕过；再看参考译文与译点';
    case 'review':
      return '回看错题本里未掌握的题，遮住答案重做一遍';
    case 'checklist':
      return '准考证、身份证、学生证、2B 铅笔、黑色签字笔、耳机与电池、考场路线';
    default: return '';
  }
}

function taskWhy(type, ctx) {
  switch (type) {
    case 'vocab': return '利用工作日的碎片时间滚动记忆；连续多天比一次背很多更重要。';
    case 'listen': return '听力靠“每天耳朵泡一泡”。一组只要 10 分钟，但要坚持。';
    case 'cloze': return '选词填空考词性、搭配和逻辑，是阅读里最容易短期提分的题型。';
    case 'matching': return '信息匹配先练定位速度，再练同义替换识别。';
    case 'sectionC': return '仔细阅读分值最高，重点练定位和排除干扰项。';
    case 'writing': return '先背结构，再换话题套用；每周一篇，考前不慌。';
    case 'translation': return '翻译先保证“主干对、时态对”，再积累中国文化高频表达。';
    case 'review': return '错题不回头看等于没做；把错题本刷薄就是提分。';
    default: return '';
  }
}

function makeTask(token, ctx) {
  const { dateStr, settings, phase, ords } = ctx;
  const type = token.type;
  const kind = KIND_BY_TYPE[type];
  let exam = null;
  let groups = [];
  let paperForTitle = '';
  let route = '';
  let p = token.p;
  let id = `${dateStr}-${type}`;

  switch (type) {
    case 'vocab':
    case 'vocab4': {
      const src = token.src;
      if (type === 'vocab' && token.n === 0) {
        const reviewRoute = `#/vocab?src=${src}&n=0&mode=review&task=${id}&date=${dateStr}`;
        return {
          id, type, kind, min: false, src, n: 0,
          title: taskTitle(type, { src }) + ' · 复习到期词',
          detail: '新词已学完：今天只复习到期词，快速过一遍卡片',
          why: taskWhy(type),
          minutes: token.minutes, route: reviewRoute, minRoute: reviewRoute,
        };
      }
      const std = `#/vocab?src=${src}&n=${token.n}&mode=daily&task=${id}&date=${dateStr}`;
      const minRoute = `#/vocab?src=${src}&n=10&mode=review&task=${id}&date=${dateStr}`;
      return {
        id, type, kind, min: false, src, n: token.n,
        title: taskTitle(type, { src }),
        detail: (type === 'vocab' && src === 'cet6')
          ? `故事 ${token.n} 个新词 + 到期复习：读故事 → 挖空填词 → 听写 → 跟读`
          : taskDetail(type, { n: token.n }),
        why: taskWhy(type),
        minutes: token.minutes, route: std, minRoute,
      };
    }
    case 'listen': {
      const isPair = token.groups >= 2;
      const n = isPair ? ords.pair : ords.single;
      const pack = listeningForSlot(n, token.groups);
      exam = pack.paper;
      groups = pack.groups;
      paperForTitle = PAPER_INFO[exam]?.label || exam;
      id = `${dateStr}-listen` + (isPair ? `-g${groups.join('')}` : '');
      route = `#/listening?exam=${exam}&g=${groups[0]}` +
        (isPair ? `&groups=${groups.join(',')}` : '') +
        `&task=${id}&date=${dateStr}`;
      break;
    }
    case 'listenFull': {
      const n = ords.listenFull;
      exam = fullListeningPaper(n);
      paperForTitle = PAPER_INFO[exam]?.label || exam;
      route = `#/listening?exam=${exam}&g=all&task=${id}&date=${dateStr}`;
      break;
    }
    case 'cloze':
    case 'matching': {
      exam = stagePaperForReading(phase, dateStr, settings, type) || READING_PAPERS[ords[type] % READING_PAPERS.length];
      paperForTitle = PAPER_INFO[exam]?.label || exam;
      route = `#/reading?exam=${exam}&part=${type}&task=${id}&date=${dateStr}`;
      break;
    }
    case 'sectionC': {
      exam = stagePaperForReading(phase, dateStr, settings, type) || READING_PAPERS[ords.sectionC % READING_PAPERS.length];
      paperForTitle = PAPER_INFO[exam]?.label || exam;
      route = `#/reading?exam=${exam}&part=sectionC&p=${p}&task=${id}&date=${dateStr}`;
      break;
    }
    case 'readingFull': {
      exam = stagePaperForReading(phase, dateStr, settings, type) || READING_PAPERS[ords.readingFull % READING_PAPERS.length];
      paperForTitle = PAPER_INFO[exam]?.label || exam;
      route = `#/reading?exam=${exam}&part=all&p=${p || 0}&task=${id}&date=${dateStr}`;
      break;
    }
    case 'writing': {
      exam = stagePaperForReading(phase, dateStr, settings, type) || READING_PAPERS[ords.writing % READING_PAPERS.length];
      paperForTitle = PAPER_INFO[exam]?.label || exam;
      route = `#/writing?exam=${exam}&task=${id}&date=${dateStr}`;
      break;
    }
    case 'translation': {
      exam = stagePaperForReading(phase, dateStr, settings, type) || READING_PAPERS[ords.translation % READING_PAPERS.length];
      paperForTitle = PAPER_INFO[exam]?.label || exam;
      route = `#/translation?exam=${exam}&task=${id}&date=${dateStr}`;
      break;
    }
    case 'review': {
      route = `#/wrongbook?task=${id}&date=${dateStr}`;
      break;
    }
    case 'checklist': {
      route = '';
      break;
    }
    default:
      route = '';
  }

  const detailCtx = { src: token.src, n: token.n, groups, p, phase, settings };
  return {
    id, type, kind, exam, groups, p: token.p, minutes: token.minutes,
    title: taskTitle(type, { paperLabel: paperForTitle, groups, p }),
    detail: taskDetail(type, detailCtx),
    why: taskWhy(type),
    route,
    min: false,
  };
}

/**
 * 生成某一天的完整计划。
 */
export function getDailyPlan(dateStr, settings = DEFAULT_SETTINGS) {
  const s = { ...DEFAULT_SETTINGS, ...settings };
  const info = getPhaseInfo(dateStr, s);
  const base = {
    date: dateStr, day: info.day, weekday: weekdayCN(dateStr), weekdayIndex: weekdayIndex(dateStr),
    isWeekend: [0, 6].includes(weekdayIndex(dateStr)),
    status: info.status, phase: info.num, phaseKey: info.key, phaseName: info.name,
    phaseShort: info.short, phaseFocus: info.focus, track: s.track,
    trackName: info.trackName, examName: info.examName, examLabel: info.examLabel,
    examDate: info.examDate, nextExam: info.nextExam || null,
    daysToExam: info.daysToExam, daysToScore: info.daysToScore ?? null,
  };

  if (info.status !== 'learn') {
    return { ...base, tasks: [], minimumTasks: [], totalMinutes: 0, minimumMinutes: 0, notes: [] };
  }

  const tokens = getTaskTokens(dateStr, s);
  // 统计各种任务在当天之前出现的次数（同一天内多个同类任务按先后递增）
  const ords = {
    single: slotBefore(dateStr, s, t => t.type === 'listen' && t.groups < 2),
    pair: slotBefore(dateStr, s, t => t.type === 'listen' && t.groups >= 2),
    listenFull: slotBefore(dateStr, s, t => t.type === 'listenFull'),
    cloze: slotBefore(dateStr, s, t => t.type === 'cloze'),
    matching: slotBefore(dateStr, s, t => t.type === 'matching'),
    sectionC: slotBefore(dateStr, s, t => t.type === 'sectionC'),
    readingFull: slotBefore(dateStr, s, t => t.type === 'readingFull'),
    writing: slotBefore(dateStr, s, t => t.type === 'writing'),
    translation: slotBefore(dateStr, s, t => t.type === 'translation'),
  };
  const ctx = { dateStr, settings: s, phase: info.num, ords };
  const tasks = tokens.map(t => makeTask(t, ctx));

  // 每天第一个词汇任务是“10 分钟保底”
  const firstVocab = tasks.find(t => t.type === 'vocab' || t.type === 'vocab4');
  if (firstVocab) firstVocab.min = true;

  const totalMinutes = tasks.reduce((a, t) => a + t.minutes, 0);
  const minimumTasks = tasks.filter(t => t.min);
  const minimumMinutes = minimumTasks.reduce((a, t) => a + t.minutes, 0);

  const notes = [];
  if (s.track === 'cet4' && info.num >= 2) {
    notes.push('四级保底路线：单词用四级核心词；真题用六级材料降维训练，正确率 50% 即达标。六级顺延到 ' + (s.dec6Date || '2027-12-11') + '。');
  }
  if (info.num === 2 && s.track === 'cet6' && diffDays(s.scoreDate || '2027-02-26', dateStr) >= 0 && diffDays(s.scoreDate || '2027-02-26', dateStr) <= 7) {
    notes.push('出分周：查到四级成绩后，在「设置 → 考试路线」里确认走六级直通还是四级保底。');
  }
  if (info.num === 1 && diffDays(dateStr, s.scoreDate || '2027-02-26') <= 14 && diffDays(dateStr, s.scoreDate || '2027-02-26') >= 0) {
    notes.push('四级出分日：' + (s.scoreDate || '2027-02-26') + '。如果低于 425 分，出分后在设置里一键切到「四级保底」。');
  }

  return {
    ...base, tasks, minimumTasks, totalMinutes, minimumMinutes, notes,
    focus: info.focus,
  };
}

/** 连续打卡天数（今天没打卡时从昨天往前数） */
export function calcStreak(daily, todayStr) {
  let cur = todayStr;
  if (!daily?.[cur]?.checkedIn) cur = addDays(cur, -1);
  let streak = 0;
  let guard = 0;
  while (daily?.[cur]?.checkedIn && guard < 1000) {
    streak++;
    cur = addDays(cur, -1);
    guard++;
  }
  return streak;
}

/** 最长连续打卡 */
export function calcLongestStreak(daily) {
  const dates = Object.keys(daily || {}).filter(d => daily[d]?.checkedIn).sort();
  let best = 0, cur = 0, prev = null;
  for (const d of dates) {
    if (prev && diffDays(prev, d) === 1) cur++;
    else cur = 1;
    best = Math.max(best, cur);
    prev = d;
  }
  return best;
}

/** 全部计划日期（Day 1 – Day 173，考试日） */
export function planDates(settings = DEFAULT_SETTINGS) {
  const out = [];
  for (let d = 1; d <= 173; d++) out.push(addDays(settings.startDate || START_DATE, d - 1));
  return out;
}

/**
 * 月度 / 阶段进度信息（用于“计划”页）
 */
export function getPlanOverview(settings = DEFAULT_SETTINGS, todayStr = fmtDate(new Date())) {
  const s = { ...DEFAULT_SETTINGS, ...settings };
  const start = s.startDate || START_DATE;
  const examDate = getExamDate(s);
  const totalDays = diffDays(start, examDate);
  const cur = getPhaseInfo(todayStr, s);
  return {
    start, examDate, totalDays,
    currentDay: cur.day, currentPhase: cur,
    phases: PHASES.map(p => ({ ...p })),
    scoreDate: s.scoreDate, dec6Date: s.dec6Date,
    exam: getExamInfo(s),
  };
}
