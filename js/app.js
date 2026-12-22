/**
 * 应用入口：hash 路由 + 页面调度 + Service Worker 注册。
 */
import { parseHash, refreshShell, errorHtml, loadingHtml } from './ui.js';
import { state } from './store.js';

import * as pageToday from './pages/today.js';
import * as pagePlan from './pages/plan.js';
import * as pageVocab from './pages/vocab.js';
import * as pageListening from './pages/listening.js';
import * as pageReading from './pages/reading.js';
import * as pageWriting from './pages/writing.js';
import * as pagePapers from './pages/papers.js';
import * as pageWrongbook from './pages/wrongbook.js';
import * as pageStats from './pages/stats.js';
import * as pageSettings from './pages/settings.js';

const ROUTES = {
  today: { render: pageToday.render, tab: 'today', title: '今日任务' },
  plan: { render: pagePlan.render, tab: 'today', title: '全程计划' },
  vocab: { render: pageVocab.render, tab: 'vocab', title: '背单词' },
  listening: { render: pageListening.render, tab: 'papers', title: '听力练习' },
  reading: { render: pageReading.render, tab: 'papers', title: '阅读练习' },
  writing: { render: pageWriting.renderWriting, tab: 'papers', title: '写作训练' },
  translation: { render: pageWriting.renderTranslation, tab: 'papers', title: '翻译训练' },
  papers: { render: pagePapers.renderList, tab: 'papers', title: '真题题库' },
  paper: { render: pagePapers.renderPaper, tab: 'papers', title: '试卷详情' },
  wrongbook: { render: pageWrongbook.render, tab: 'wrongbook', title: '错题本' },
  stats: { render: pageStats.render, tab: 'stats', title: '学习数据' },
  settings: { render: pageSettings.render, tab: '', title: '设置' },
};

let renderSeq = 0;

function setActiveTab(tab) {
  document.querySelectorAll('#tabbar .tab').forEach(el => {
    el.classList.toggle('active', Boolean(tab) && el.dataset.tab === tab);
  });
}

async function route() {
  const h = parseHash();
  let entry = ROUTES[h.path];
  if (!entry) {
    location.replace('#/today');
    return;
  }

  const seq = ++renderSeq;
  const root = document.getElementById('app');
  if (!root) return;

  // 清理上一页的计时器 / 事件
  if (typeof window.__cet6Cleanup === 'function') {
    try { window.__cet6Cleanup(); } catch (e) { /* ignore */ }
    window.__cet6Cleanup = null;
  }
  root.onclick = null;
  root.onchange = null;
  root.oninput = null;
  root.onsubmit = null;

  setActiveTab(entry.tab);
  refreshShell();
  document.title = `${entry.title} · 六级上岸`;
  root.innerHTML = loadingHtml();
  window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });

  try {
    await entry.render(root, h.params, h);
  } catch (err) {
    console.error(err);
    if (seq === renderSeq) root.innerHTML = errorHtml(err);
  }
}

function boot() {
  refreshShell();
  route();
  window.addEventListener('hashchange', route);

  // 从别的页面回来时，如果本地日期跨天，自动刷新今日页
  let lastDate = new Date().toDateString();
  setInterval(() => {
    const now = new Date().toDateString();
    if (now !== lastDate) {
      lastDate = now;
      refreshShell();
      if (parseHash().path === 'today') route();
    }
  }, 60 * 1000);

  // Service Worker：只在 http(s) 下注册（GitHub Pages / 本地服务器）
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register(new URL('../sw.js', import.meta.url)).catch(err => {
        console.warn('Service Worker 注册失败（不影响在线使用）', err);
      });
    });
  }
}

boot();
