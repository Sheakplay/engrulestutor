/**
 * js/app.js
 * Main controller for English Grammar Academy.
 * Manages curriculum loading, caching, localStorage progress persistence,
 * the hash router (#dashboard, #courses, #course/<moduleId>, #roadmap, #cheatsheet,
 * #trainer/<moduleId>/<lessonId>, #matrix, #mistakes, #dictation, #diagnostic,
 * #translate, #review/<lessonId>), Lesson / Mixed Exam / SRS Mistakes / Dictation /
 * Lesson Review / Level Diagnostic / RU→EN Translation session modes,
 * Theory deep-links, split-pane resizing, and extended keyboard shortcuts.
 * Non-trainer screens are rendered by js/views.js (window.AcademyViews).
 */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'ega_progress_v1';
  const DICTATION_COUNT = 10;
  const TRANSLATION_COUNT = 10;
  const REVIEW_TASK_COUNT = 6;
  const LESSON_REVIEW_FALLBACK_INTERVALS = [3, 7, 14, 30];

  // In-memory state
  let curriculum = null;
  let flatLessons = []; // [{ ...lesson, moduleId, moduleTitle, exerciseFile, flatIndex }]
  const ruleCache = {}; // ruleFile -> markdown string
  const exerciseFileCache = {}; // exerciseFile -> { [lessonId]: Exercise[] }
  const lessonExercisesCache = {}; // lessonId -> Exercise[]
  const exerciseFileState = {}; // exerciseFile -> 'ok' | 'failed'
  let extrasCache = {}; // relPath -> parsed JSON (diagnostic / translation)

  let progress = loadProgress();

  // Navigation & async race guards
  let navigationSeq = 0;
  let theorySeq = 0;
  let currentTheoryLessonId = null;

  // Screen state: 'app' (dashboard/catalog/course/roadmap/cheatsheet) | 'trainer'
  let currentScreen = 'app';
  let currentRoute = { name: 'dashboard', params: [] };
  let viewSeq = 0;

  // Active session state
  // 'lesson' | 'exam-setup' | 'exam' | 'mistakes' | 'dictation' | 'review' | 'diagnostic' | 'translate'
  let mode = 'lesson';
  let currentLessonId = null;
  let sessionItems = [];
  let sessionIndex = 0;
  let sessionStatus = {}; // idx -> 'pending' | 'solved' | 'wrong' | 'revealed'
  let sessionMeta = {
    hintVisible: false,
    checked: false,
    revealed: false,
    hadWrongAttempt: false,
    typoNudged: false,
    showingSummary: false
  };

  // Mode-specific state
  let mistakesFilter = 'due'; // 'due' | 'all'
  let mistakesSubLabel = ''; // '' or 'Weakest 10 Drill'
  let dictationScope = 'all'; // 'all' | 'lesson'
  let translationScope = 'all'; // 'all' | 'lesson'
  let reviewLessonId = null;
  let reviewRecorded = false;
  let reviewResult = null;
  let diagnosticRecorded = false;
  let diagnosticResult = null;
  let examConfig = {
    selectedModules: [],
    level: 'all',
    count: 15,
    strict: false,
    timed: false
  };
  let examRecords = {}; // idx -> { status, userDisplay, correctDisplay, diffHtml }
  let examTimerInterval = null;
  let examSecondsLeft = 0;
  let examStartedAt = 0;
  let examHistoryRecorded = false;

  function defaultProgress() {
    return {
      completed: {},
      mistakes: {},
      lastLessonId: null,
      lastTaskIndex: 0,
      lastLessonTasks: {},
      streak: 0,
      bestStreak: 0,
      theoryOpen: true,
      theoryWidthPct: 42,
      theoryLang: 'en',
      dailyLog: {},
      dailyGoal: 15,
      examHistory: [],
      autoRead: false,
      lessonReviews: {},
      haptics: true,
      replayCount: {},
      diagnostic: null,
      lastRoute: null,
      lastLessonTaskIds: {}
    };
  }

  function isPlainObject(v) {
    return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
  }

  function sanitizeLessonReviews(raw) {
    const out = {};
    if (!isPlainObject(raw)) return out;
    Object.keys(raw).forEach(function (lid) {
      const rec = raw[lid];
      if (!isPlainObject(rec)) return;
      const box = Math.max(0, Math.min(4, Math.floor(Number(rec.box) || 0)));
      const due = typeof rec.due === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rec.due) ? rec.due : dateKey(new Date());
      out[lid] = Object.assign({}, rec, {
        box: box,
        due: due,
        lastScore: typeof rec.lastScore === 'number' && isFinite(rec.lastScore) ? rec.lastScore : null,
        history: Array.isArray(rec.history) ? rec.history.slice(-20) : []
      });
    });
    return out;
  }

  function sanitizeCountMap(raw) {
    const out = {};
    if (!isPlainObject(raw)) return out;
    Object.keys(raw).forEach(function (k) {
      const n = Math.floor(Number(raw[k]));
      if (isFinite(n) && n > 0) out[k] = Math.min(n, 100000);
    });
    return out;
  }

  function sanitizeDiagnostic(raw) {
    if (!isPlainObject(raw)) return null;
    const score = Number(raw.score);
    const total = Number(raw.total);
    if (!isFinite(score) || !isFinite(total) || total <= 0) return null;
    return {
      takenAt: Number(raw.takenAt) || Date.now(),
      score: Math.max(0, Math.round(score)),
      total: Math.round(total),
      recommendedLessonId: typeof raw.recommendedLessonId === 'string' ? raw.recommendedLessonId : null,
      level: typeof raw.level === 'string' ? raw.level : null
    };
  }

  function sanitizeRoute(raw) {
    return typeof raw === 'string' && /^#[a-z]/.test(raw) && raw.length < 200 ? raw : null;
  }

  function loadProgress() {
    try {
      const raw = global.localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultProgress();
      const parsed = JSON.parse(raw);
      const merged = Object.assign(defaultProgress(), parsed, {
        completed: parsed.completed && typeof parsed.completed === 'object' ? parsed.completed : {},
        mistakes: parsed.mistakes && typeof parsed.mistakes === 'object' ? parsed.mistakes : {},
        lastLessonTasks: parsed.lastLessonTasks && typeof parsed.lastLessonTasks === 'object' ? parsed.lastLessonTasks : {},
        dailyLog: parsed.dailyLog && typeof parsed.dailyLog === 'object' ? parsed.dailyLog : {},
        examHistory: Array.isArray(parsed.examHistory) ? parsed.examHistory : [],
        theoryLang: parsed.theoryLang === 'ru' ? 'ru' : 'en',
        lessonReviews: sanitizeLessonReviews(parsed.lessonReviews),
        haptics: parsed.haptics !== false,
        replayCount: sanitizeCountMap(parsed.replayCount),
        diagnostic: sanitizeDiagnostic(parsed.diagnostic),
        lastRoute: sanitizeRoute(parsed.lastRoute),
        lastLessonTaskIds: isPlainObject(parsed.lastLessonTaskIds) ? parsed.lastLessonTaskIds : {}
      });
      if (global.AcademyFeatures && typeof global.AcademyFeatures.normalizeAllMistakes === 'function') {
        global.AcademyFeatures.normalizeAllMistakes(merged);
      }
      if (global.AcademyFeatures && typeof global.AcademyFeatures.sanitizeProgressExtras === 'function') {
        try { global.AcademyFeatures.sanitizeProgressExtras(merged); } catch (_) { /* keep app-side sanitising */ }
      }
      return merged;
    } catch (_) {
      return defaultProgress();
    }
  }

  function saveProgress() {
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
    } catch (_) {
      // Ignore quota / private mode errors
    }
  }

  function escapeHtml(str) {
    if (global.MarkdownParser && typeof global.MarkdownParser.escapeHtml === 'function') {
      return global.MarkdownParser.escapeHtml(str);
    }
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /** Local-date key "YYYY-MM-DD" (same format as AcademyFeatures.getDateKey). */
  function dateKey(d) {
    const dt = d || new Date();
    return dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0');
  }

  /** Whole days from today (local) until "YYYY-MM-DD" (negative = overdue). */
  function daysUntil(key) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ''));
    if (!m) return 0;
    const target = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
    const now = new Date();
    now.setHours(12, 0, 0, 0);
    return Math.round((target.getTime() - now.getTime()) / 86400000);
  }

  function addDaysKey(days) {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() + days);
    return dateKey(d);
  }

  // Deterministic PRNG (xmur3 string hash + mulberry32) for stable per-lesson task order
  function xmur3(str) {
    let h = 1779033703 ^ str.length;
    for (let i = 0; i < str.length; i += 1) {
      h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
      h = (h << 13) | (h >>> 19);
    }
    return function () {
      h = Math.imul(h ^ (h >>> 16), 2246822507);
      h = Math.imul(h ^ (h >>> 13), 3266489909);
      return (h ^= h >>> 16) >>> 0;
    };
  }

  function mulberry32(a) {
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /**
   * Seeded Fisher–Yates shuffle + a deterministic pass that breaks up runs of the
   * same exercise type, so lessons are mixed (not MC,MC,fill,fill…) yet STABLE
   * across reloads for the same seed (lessonId + replayCount).
   */
  function seededShuffle(list, seedStr) {
    const rand = mulberry32(xmur3(String(seedStr))());
    const arr = list.slice();
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rand() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    function typeOf(x) { return x && x.type; }
    for (let i = 1; i < arr.length; i += 1) {
      if (typeOf(arr[i]) !== typeOf(arr[i - 1])) continue;
      for (let j = i + 1; j < arr.length; j += 1) {
        if (typeOf(arr[j]) !== typeOf(arr[i - 1]) && (i + 1 >= arr.length || typeOf(arr[j]) !== typeOf(arr[i + 1]) || j === i + 1)) {
          const tmp = arr[i];
          arr[i] = arr[j];
          arr[j] = tmp;
          break;
        }
      }
    }
    return arr;
  }

  function randomShuffle(list) {
    const arr = list.slice();
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function features() {
    return global.AcademyFeatures || null;
  }

  function featureFn(name) {
    const f = global.AcademyFeatures;
    return f && typeof f[name] === 'function' ? f[name] : null;
  }

  function syncHaptics() {
    const fn = featureFn('setHapticsEnabled');
    if (fn) {
      try { fn(progress.haptics !== false); } catch (_) { /* ignore */ }
    }
  }

  function hapticFx(kind) {
    if (progress.haptics === false) return;
    // Browsers block (and log) vibrate() before the first user gesture
    const ua = global.navigator && global.navigator.userActivation;
    if (ua && !ua.hasBeenActive) return;
    const fn = featureFn('haptic');
    if (fn) {
      try { fn(kind); } catch (_) { /* ignore */ }
    }
  }

  function showToast(message, tone) {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = 'toast' + (tone ? ' toast-' + tone : '');
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(function () {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 0.25s';
      setTimeout(function () {
        if (toast.parentNode) toast.parentNode.removeChild(toast);
      }, 260);
    }, 2600);
  }

  function getLessonMeta(lessonId) {
    return flatLessons.find(function (l) { return l.id === lessonId; }) || null;
  }

  async function fetchJson(relPath) {
    const url = './' + relPath.replace(/^\.?\//, '');
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) {
      throw new Error('Failed to load ' + url + ' (HTTP ' + res.status + ')');
    }
    return res.json();
  }

  async function fetchText(relPath) {
    const url = './' + relPath.replace(/^\.?\//, '');
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) {
      throw new Error('Failed to load ' + url + ' (HTTP ' + res.status + ')');
    }
    return res.text();
  }

  function resolveRulePath(ruleFile, lang) {
    const activeLang = lang || (progress.theoryLang === 'ru' ? 'ru' : 'en');
    const clean = String(ruleFile || '').replace(/^\.?\//, '');
    if (activeLang === 'ru' && clean.startsWith('rules/') && !clean.startsWith('rules/ru/')) {
      return 'rules/ru/' + clean.slice('rules/'.length);
    }
    return clean;
  }

  async function loadRule(ruleFile, explicitLang) {
    const activeLang = explicitLang || (progress.theoryLang === 'ru' ? 'ru' : 'en');
    const resolved = resolveRulePath(ruleFile, activeLang);
    if (ruleCache[resolved]) return ruleCache[resolved];
    try {
      const md = await fetchText(resolved);
      ruleCache[resolved] = md;
      return md;
    } catch (err) {
      // Graceful fallback to English rule if RU translation is missing
      if (activeLang === 'ru' && resolved !== ruleFile) {
        if (ruleCache[ruleFile]) return ruleCache[ruleFile];
        const fallbackMd = await fetchText(ruleFile);
        ruleCache[ruleFile] = fallbackMd;
        return fallbackMd;
      }
      throw err;
    }
  }

  function syncTheoryLangUi() {
    const lang = progress.theoryLang === 'ru' ? 'ru' : 'en';
    const wrap = document.getElementById('theory-lang-switch');
    if (!wrap) return;
    wrap.querySelectorAll('.theory-lang-btn').forEach(function (btn) {
      const isActive = btn.getAttribute('data-lang') === lang;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    });
  }

  async function setTheoryLang(lang) {
    const nextLang = lang === 'ru' ? 'ru' : 'en';
    if (progress.theoryLang === nextLang) return;
    progress.theoryLang = nextLang;
    saveProgress();
    syncTheoryLangUi();

    // Reload currently displayed lesson theory immediately while preserving scroll ratio
    if (currentTheoryLessonId) {
      const meta = getLessonMeta(currentTheoryLessonId);
      const bodyEl = document.getElementById('theory-body');
      const prevRatio = (bodyEl && bodyEl.scrollHeight > bodyEl.clientHeight)
        ? (bodyEl.scrollTop / (bodyEl.scrollHeight - bodyEl.clientHeight))
        : 0;
      if (meta) {
        const ok = await renderTheoryForLesson(meta);
        if (ok && bodyEl && prevRatio > 0) {
          bodyEl.scrollTop = Math.round(prevRatio * (bodyEl.scrollHeight - bodyEl.clientHeight));
        }
      }
    }
    showToast(nextLang === 'ru' ? 'Теория переключена на русский (RU)' : 'Theory switched to English (EN)');
  }

  const exerciseFilePromises = {}; // exerciseFile -> in-flight Promise (dedupes parallel loads)

  function loadExerciseFile(exerciseFile) {
    if (exerciseFileCache[exerciseFile]) return Promise.resolve(exerciseFileCache[exerciseFile]);
    if (exerciseFileState[exerciseFile] === 'failed') {
      return Promise.reject(new Error('Exercise bank not available yet: ' + exerciseFile));
    }
    if (!exerciseFilePromises[exerciseFile]) {
      exerciseFilePromises[exerciseFile] = fetchExerciseFile(exerciseFile).then(function (data) {
        delete exerciseFilePromises[exerciseFile];
        return data;
      }, function (err) {
        delete exerciseFilePromises[exerciseFile];
        throw err;
      });
    }
    return exerciseFilePromises[exerciseFile];
  }

  async function fetchExerciseFile(exerciseFile) {
    let data;
    try {
      data = await fetchJson(exerciseFile);
    } catch (err) {
      exerciseFileState[exerciseFile] = 'failed';
      throw err;
    }
    if (!data || typeof data !== 'object') data = {};
    exerciseFileState[exerciseFile] = 'ok';
    exerciseFileCache[exerciseFile] = data;
    Object.keys(data).forEach(function (lessonId) {
      if (Array.isArray(data[lessonId])) {
        lessonExercisesCache[lessonId] = data[lessonId];
      }
    });
    return data;
  }

  async function loadLessonExercises(lessonId) {
    if (lessonExercisesCache[lessonId]) return lessonExercisesCache[lessonId];
    const meta = getLessonMeta(lessonId);
    if (!meta) return [];
    try {
      await loadExerciseFile(meta.exerciseFile);
    } catch (_) {
      return [];
    }
    return lessonExercisesCache[lessonId] || [];
  }

  async function loadAllExerciseFiles() {
    if (!curriculum) return;
    const files = curriculum.modules.map(function (m) { return m.exerciseFile; });
    await Promise.allSettled(files.map(function (f) { return loadExerciseFile(f); }));
  }

  function pruneOrphanedMistakes() {
    if (!progress.mistakes || !Object.keys(lessonExercisesCache).length) return;
    const validIds = new Set();
    Object.keys(lessonExercisesCache).forEach(function (lid) {
      const list = lessonExercisesCache[lid];
      if (Array.isArray(list)) {
        list.forEach(function (ex) {
          if (ex && ex.id) validIds.add(ex.id);
        });
      }
    });
    if (!validIds.size) return;

    let changed = false;
    Object.keys(progress.mistakes).forEach(function (exId) {
      if (!validIds.has(exId)) {
        delete progress.mistakes[exId];
        changed = true;
      }
    });
    if (changed) {
      saveProgress();
    }
  }

  function getOverallTotals() {
    let total = 0;
    let completed = 0;
    flatLessons.forEach(function (lesson) {
      const exList = lessonExercisesCache[lesson.id];
      if (Array.isArray(exList) && exList.length) {
        total += exList.length;
        exList.forEach(function (ex) {
          if (progress.completed[ex.id]) completed += 1;
        });
      }
    });
    return { completed: completed, total: total };
  }

  /* ========================================================================
     UI HELPERS: TOPBAR, DROPDOWNS, THEORY PANEL, SPLITTER, SPEECH
     ======================================================================== */

  function isMobileViewport() {
    return global.innerWidth <= 920;
  }

  function applyLayoutPreferences() {
    const theoryPane = document.getElementById('theory-pane');
    const splitter = document.getElementById('pane-splitter');
    const railBtn = document.getElementById('theory-rail-btn');
    const backdrop = document.getElementById('theory-backdrop');

    const open = isMobileViewport() ? false : Boolean(progress.theoryOpen);
    setTheoryOpen(open, false);

    if (theoryPane && !isMobileViewport()) {
      const pct = Math.min(64, Math.max(24, Number(progress.theoryWidthPct) || 42));
      theoryPane.style.width = pct + '%';
    }
    if (splitter) {
      splitter.classList.toggle('collapsed', !open);
    }
    if (railBtn) {
      railBtn.classList.toggle('active', open);
      railBtn.setAttribute('aria-expanded', String(open));
    }
    if (backdrop) {
      backdrop.hidden = true;
    }
  }

  function setTheoryOpen(open, persist) {
    const theoryPane = document.getElementById('theory-pane');
    const splitter = document.getElementById('pane-splitter');
    const railBtn = document.getElementById('theory-rail-btn');
    const backdrop = document.getElementById('theory-backdrop');

    if (theoryPane) theoryPane.classList.toggle('collapsed', !open);
    if (splitter) splitter.classList.toggle('collapsed', !open);
    if (railBtn) {
      railBtn.classList.toggle('active', open);
      railBtn.setAttribute('aria-expanded', String(open));
    }
    if (backdrop) {
      backdrop.hidden = !(open && isMobileViewport());
    }

    if (persist !== false && !isMobileViewport()) {
      progress.theoryOpen = Boolean(open);
      saveProgress();
    }
  }

  function toggleTheoryPanel() {
    const theoryPane = document.getElementById('theory-pane');
    const currentlyOpen = theoryPane && !theoryPane.classList.contains('collapsed');
    setTheoryOpen(!currentlyOpen, true);
  }

  function initSplitter() {
    const splitter = document.getElementById('pane-splitter');
    const theoryPane = document.getElementById('theory-pane');
    const workspace = document.getElementById('workspace');
    if (!splitter || !theoryPane || !workspace) return;

    let dragging = false;

    function onMove(clientX) {
      if (!dragging) return;
      const rect = workspace.getBoundingClientRect();
      const rail = workspace.querySelector('.theory-rail');
      const railWidth = rail ? rail.getBoundingClientRect().width : 40;
      const padLeft = parseFloat(global.getComputedStyle(workspace).paddingLeft) || 0;
      const leftOffset = rect.left + padLeft + railWidth;
      const available = rect.width - padLeft - railWidth;
      if (available <= 0) return;
      const rawPct = ((clientX - leftOffset) / available) * 100;
      const clamped = Math.min(64, Math.max(24, rawPct));
      theoryPane.style.width = clamped.toFixed(2) + '%';
      progress.theoryWidthPct = Math.round(clamped);
    }

    splitter.addEventListener('mousedown', function (e) {
      e.preventDefault();
      dragging = true;
      splitter.classList.add('dragging');
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
    });

    global.addEventListener('mousemove', function (e) {
      if (dragging) onMove(e.clientX);
    });

    global.addEventListener('mouseup', function () {
      if (!dragging) return;
      dragging = false;
      splitter.classList.remove('dragging');
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      saveProgress();
    });

    splitter.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const delta = e.key === 'ArrowLeft' ? -3 : 3;
        const next = Math.min(64, Math.max(24, (progress.theoryWidthPct || 42) + delta));
        progress.theoryWidthPct = next;
        theoryPane.style.width = next + '%';
        saveProgress();
      }
    });
  }

  function syncSpeechUi() {
    const accentLabel = global.SpeechManager && typeof global.SpeechManager.getAccentLabel === 'function'
      ? global.SpeechManager.getAccentLabel()
      : 'US';
    const rateLabel = global.SpeechManager && typeof global.SpeechManager.getRateLabel === 'function'
      ? global.SpeechManager.getRateLabel()
      : '1×';

    const el1 = document.getElementById('accent-toggle-label');
    const el2 = document.getElementById('verbs-accent-label');
    if (el1) el1.textContent = accentLabel;
    if (el2) el2.textContent = accentLabel;

    const speedEl = document.getElementById('speed-toggle-label');
    const speedBtn = document.getElementById('speed-toggle-btn');
    if (speedEl) speedEl.textContent = rateLabel;
    if (speedBtn) speedBtn.classList.toggle('is-slow', rateLabel !== '1×');

    const dictSpeedBtn = document.getElementById('dictation-speed-btn');
    if (dictSpeedBtn) {
      dictSpeedBtn.classList.toggle('active-slow', rateLabel !== '1×');
      dictSpeedBtn.textContent = rateLabel === '1×' ? 'Speed: 1× (Normal)' : 'Speed: 0.75× (Slow)';
    }
  }

  function updateGlobalStatsUI() {
    const totals = getOverallTotals();

    const overallEl = document.getElementById('overall-progress-text');
    if (overallEl) {
      overallEl.textContent = totals.completed + ' / ' + (totals.total || '…');
    }

    const dropdownStats = document.getElementById('dropdown-total-stats');
    if (dropdownStats) {
      dropdownStats.textContent = totals.completed + ' / ' + totals.total + ' tasks';
    }

    // Streak badge
    const streakBadge = document.getElementById('streak-badge');
    const streakCount = document.getElementById('streak-count');
    if (streakBadge && streakCount) {
      if (progress.streak >= 2) {
        streakBadge.hidden = false;
        streakCount.textContent = String(progress.streak);
      } else {
        streakBadge.hidden = true;
      }
    }

    // Mistakes badge (SRS due vs total)
    const counts = global.AcademyFeatures
      ? global.AcademyFeatures.getMistakeCounts(progress)
      : { due: Object.keys(progress.mistakes).length, total: Object.keys(progress.mistakes).length };

    const mistakeBadge = document.getElementById('mistakes-count-badge');
    const mistakesBtn = document.getElementById('mistakes-btn');
    if (mistakeBadge) {
      if (counts.due > 0) {
        mistakeBadge.hidden = false;
        mistakeBadge.classList.remove('badge-scheduled');
        mistakeBadge.textContent = String(counts.due);
      } else if (counts.total > 0) {
        mistakeBadge.hidden = false;
        mistakeBadge.classList.add('badge-scheduled');
        mistakeBadge.textContent = String(counts.total);
      } else {
        mistakeBadge.hidden = true;
        mistakeBadge.classList.remove('badge-scheduled');
      }
    }
    if (mistakesBtn) {
      mistakesBtn.title = 'Spaced-repetition Mistakes Review (' + counts.due + ' due today, ' + counts.total + ' total)';
      mistakesBtn.classList.toggle('active-mode', mode === 'mistakes');
    }

    // Mode button active states
    const examBtn = document.getElementById('mixed-exam-btn');
    const dictBtn = document.getElementById('dictation-btn');
    if (examBtn) examBtn.classList.toggle('active-mode', mode === 'exam' || mode === 'exam-setup');
    if (dictBtn) dictBtn.classList.toggle('active-mode', mode === 'dictation');
  }

  function updateTopbarLessonInfo() {
    const numEl = document.getElementById('topbar-lesson-num');
    const titleEl = document.getElementById('topbar-lesson-title');
    const stepEl = document.getElementById('step-pill');
    const prevBtn = document.getElementById('prev-lesson-btn');
    const nextBtn = document.getElementById('next-lesson-btn');

    if (mode === 'exam-setup') {
      if (numEl) numEl.textContent = 'EX';
      if (titleEl) titleEl.textContent = 'Mixed Exam Builder';
      if (stepEl) stepEl.hidden = true;
      if (prevBtn) prevBtn.disabled = true;
      if (nextBtn) nextBtn.disabled = true;
      return;
    }

    if (mode === 'exam') {
      if (numEl) numEl.textContent = 'EX';
      if (titleEl) titleEl.textContent = examConfig.strict ? 'Mixed Exam (Strict)' : 'Mixed Exam';
      if (stepEl) {
        stepEl.hidden = Boolean(sessionMeta.showingSummary);
        stepEl.textContent = sessionItems.length + ' Qs';
      }
      if (prevBtn) prevBtn.disabled = true;
      if (nextBtn) nextBtn.disabled = true;
      return;
    }

    if (mode === 'mistakes') {
      if (numEl) numEl.textContent = '!!';
      if (titleEl) titleEl.textContent = mistakesSubLabel || 'Mistakes Review (SRS)';
      if (stepEl) {
        if (sessionMeta.showingSummary) {
          stepEl.hidden = true;
        } else {
          let remainingInSession = 0;
          for (let i = 0; i < sessionItems.length; i += 1) {
            if (sessionStatus[i] !== 'solved') remainingInSession += 1;
          }
          stepEl.hidden = false;
          stepEl.textContent = remainingInSession + ' left';
        }
      }
      if (prevBtn) prevBtn.disabled = true;
      if (nextBtn) nextBtn.disabled = true;
      return;
    }

    if (mode === 'dictation') {
      if (numEl) numEl.textContent = '🎧';
      if (titleEl) titleEl.textContent = 'Dictation Mode';
      if (stepEl) {
        stepEl.hidden = Boolean(sessionMeta.showingSummary);
        stepEl.textContent = sessionItems.length + ' clips';
      }
      if (prevBtn) prevBtn.disabled = true;
      if (nextBtn) nextBtn.disabled = true;
      return;
    }

    if (mode === 'review' || mode === 'diagnostic' || mode === 'translate') {
      const reviewMeta = mode === 'review' ? getLessonMeta(reviewLessonId) : null;
      if (numEl) numEl.textContent = mode === 'review' ? '↻' : (mode === 'diagnostic' ? 'DG' : 'RU');
      if (titleEl) {
        titleEl.textContent = mode === 'review'
          ? 'Повтор: ' + (reviewMeta ? reviewMeta.title : '')
          : (mode === 'diagnostic' ? 'Диагностика уровня' : 'Перевод RU→EN');
      }
      if (stepEl) {
        stepEl.hidden = Boolean(sessionMeta.showingSummary) || !sessionItems.length;
        stepEl.textContent = (sessionIndex + 1) + ' / ' + sessionItems.length;
      }
      if (prevBtn) prevBtn.disabled = true;
      if (nextBtn) nextBtn.disabled = true;
      return;
    }

    const meta = getLessonMeta(currentLessonId);
    if (!meta) return;

    if (numEl) numEl.textContent = String(meta.number).padStart(2, '0');
    if (titleEl) titleEl.textContent = meta.title;
    if (stepEl) {
      stepEl.hidden = false;
      stepEl.textContent = meta.number + ' / ' + flatLessons.length;
    }
    if (prevBtn) prevBtn.disabled = meta.flatIndex <= 0;
    if (nextBtn) nextBtn.disabled = meta.flatIndex >= flatLessons.length - 1;
  }

  function renderLessonDropdown() {
    const listEl = document.getElementById('lesson-dropdown-list');
    if (!listEl || !curriculum) return;

    // Count active mistakes per lesson for Weakest Topics radar dots
    const mistakesByLesson = {};
    Object.keys(progress.mistakes || {}).forEach(function (exId) {
      const rec = progress.mistakes[exId];
      if (rec && rec.lessonId) {
        mistakesByLesson[rec.lessonId] = (mistakesByLesson[rec.lessonId] || 0) + 1;
      }
    });

    const html = curriculum.modules.map(function (mod) {
      let modDone = 0;
      let modTotal = 0;

      const itemsHtml = mod.lessons.map(function (lesson) {
        const exList = lessonExercisesCache[lesson.id];
        const total = Array.isArray(exList) ? exList.length : 0;
        let done = 0;
        if (total) {
          exList.forEach(function (ex) {
            if (progress.completed[ex.id]) done += 1;
          });
        }
        modDone += done;
        modTotal += total;

        const isActive = mode === 'lesson' && lesson.id === currentLessonId;
        const isFinished = total > 0 && done >= total;
        const mCount = mistakesByLesson[lesson.id] || 0;
        const progressLabel = total > 0
          ? (isFinished ? '✓ ' + done + '/' + total : done + '/' + total)
          : '—';

        return (
          '<button type="button" class="dropdown-lesson-item' + (isActive ? ' active' : '') + '" data-lesson-id="' + escapeHtml(lesson.id) + '" role="menuitem">' +
            '<span class="dd-num">' + String(lesson.number).padStart(2, '0') + '</span>' +
            '<span class="dd-info"><span class="dd-title">' + escapeHtml(lesson.title) + '</span></span>' +
            (mCount > 0 ? '<span class="dd-mistake-pill" title="' + mCount + ' active mistake(s)">' + mCount + '!</span>' : '') +
            '<span class="dd-level">' + escapeHtml(lesson.level) + '</span>' +
            '<span class="dd-progress' + (isFinished ? ' done' : '') + '">' + escapeHtml(progressLabel) + '</span>' +
          '</button>'
        );
      }).join('');

      const pct = modTotal > 0 ? Math.round((modDone / modTotal) * 100) : 0;
      return (
        '<div class="dropdown-module">' +
          '<div class="dropdown-module-header">' +
            '<span>' + escapeHtml(mod.title) + '</span>' +
            '<span class="dropdown-module-bar" title="' + pct + '% completed"><span class="dropdown-module-bar-fill" style="width:' + pct + '%"></span></span>' +
          '</div>' +
          itemsHtml +
        '</div>'
      );
    }).join('');

    listEl.innerHTML = html;
    updateGlobalStatsUI();
  }

  function closeLessonDropdown() {
    const menu = document.getElementById('lesson-dropdown-menu');
    const btn = document.getElementById('lesson-selector-btn');
    if (menu) menu.hidden = true;
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }

  function closeTasksDropdown() {
    const menu = document.getElementById('tasks-dropdown-menu');
    const btn = document.getElementById('tasks-selector-btn');
    if (menu) menu.hidden = true;
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }

  function isAnyOverlayOpen() {
    if (global.IrregularVerbs && typeof global.IrregularVerbs.isOpen === 'function' && global.IrregularVerbs.isOpen()) {
      return true;
    }
    if (global.AcademyFeatures && global.AcademyFeatures.isCommandPaletteOpen()) return true;
    if (global.AcademyFeatures && global.AcademyFeatures.isStatsModalOpen()) return true;
    const lessonMenu = document.getElementById('lesson-dropdown-menu');
    if (lessonMenu && !lessonMenu.hidden) return true;
    const tasksMenu = document.getElementById('tasks-dropdown-menu');
    if (tasksMenu && !tasksMenu.hidden) return true;
    const moreMenu = document.getElementById('action-more-menu');
    if (moreMenu && !moreMenu.hidden) return true;
    return false;
  }

  function toggleLessonDropdown() {
    const menu = document.getElementById('lesson-dropdown-menu');
    const btn = document.getElementById('lesson-selector-btn');
    if (!menu || !btn) return;
    const willOpen = menu.hidden;
    if (willOpen) {
      closeTasksDropdown();
      renderLessonDropdown();
      menu.hidden = false;
      btn.setAttribute('aria-expanded', 'true');
    } else {
      closeLessonDropdown();
    }
  }

  function toggleTasksDropdown() {
    const menu = document.getElementById('tasks-dropdown-menu');
    const btn = document.getElementById('tasks-selector-btn');
    if (!menu || !btn) return;
    const willOpen = menu.hidden;
    if (willOpen) {
      closeLessonDropdown();
      renderPracticeChrome();
      menu.hidden = false;
      btn.setAttribute('aria-expanded', 'true');
      const activeRow = menu.querySelector('.task-row.active');
      if (activeRow) activeRow.scrollIntoView({ block: 'nearest' });
    } else {
      closeTasksDropdown();
    }
  }

  /* ========================================================================
     THEORY PANE RENDERING & DEEP-LINKING
     ======================================================================== */

  async function renderTheoryForLesson(lessonMeta) {
    const badgeEl = document.getElementById('theory-lesson-badge');
    const levelEl = document.getElementById('theory-level-pill');
    const titleEl = document.getElementById('theory-title');
    const bodyEl = document.getElementById('theory-body');
    if (!bodyEl || !lessonMeta) return false;

    const myTheorySeq = ++theorySeq;

    if (badgeEl) badgeEl.textContent = 'Lesson ' + String(lessonMeta.number).padStart(2, '0');
    if (levelEl) {
      levelEl.textContent = lessonMeta.level || '';
      levelEl.hidden = !lessonMeta.level;
    }
    if (titleEl) titleEl.textContent = lessonMeta.title;

    bodyEl.innerHTML = '<div class="loading-state">Loading grammar rules…</div>';

    try {
      const md = await loadRule(lessonMeta.ruleFile);
      if (myTheorySeq !== theorySeq) return false;
      bodyEl.innerHTML = global.MarkdownParser.render(md);
      bodyEl.scrollTop = 0;
      currentTheoryLessonId = lessonMeta.id;
      return true;
    } catch (err) {
      if (myTheorySeq !== theorySeq) return false;
      currentTheoryLessonId = null;
      bodyEl.innerHTML =
        '<div class="summary-card error-card">' +
          '<h2>Could not load lesson theory</h2>' +
          '<p>' + escapeHtml(err.message) + '</p>' +
          '<p style="font-size:12.5px; color:var(--text-muted);">Make sure you serve this site via GitHub Pages or a local server (e.g. <code>python3 -m http.server 8000</code>).</p>' +
        '</div>';
      return false;
    }
  }

  function renderExamTheoryLock(customTitle, customMsg) {
    theorySeq += 1;
    currentTheoryLessonId = null;
    const badgeEl = document.getElementById('theory-lesson-badge');
    const levelEl = document.getElementById('theory-level-pill');
    const titleEl = document.getElementById('theory-title');
    const bodyEl = document.getElementById('theory-body');
    if (!bodyEl) return;

    const lockBadges = { dictation: 'Dictation', diagnostic: 'Диагностика', translate: 'RU→EN', review: 'Повтор' };
    if (badgeEl) badgeEl.textContent = lockBadges[mode] || 'Mixed Exam';
    if (levelEl) levelEl.hidden = true;
    if (titleEl) titleEl.textContent = customTitle || 'Theory Hidden';

    bodyEl.innerHTML =
      '<div class="exam-theory-lock">' +
        '<div class="exam-theory-lock-icon">' +
          '<svg viewBox="0 0 16 16" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
            '<rect x="3.5" y="7" width="9" height="7" rx="1.5"/>' +
            '<path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/>' +
          '</svg>' +
        '</div>' +
        '<h3>' + escapeHtml(customTitle || 'No Spoilers During Exam') + '</h3>' +
        '<p>' + escapeHtml(customMsg || 'The grammar topic and theory sheet are hidden while you answer this question. Check your answer to reveal which lesson it belongs to!') + '</p>' +
      '</div>';
  }

  function pulseTheoryHeading(targetEl) {
    if (!targetEl) return;
    targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    targetEl.classList.remove('theory-highlight-pulse');
    void targetEl.offsetWidth;
    targetEl.classList.add('theory-highlight-pulse');
    setTimeout(function () {
      targetEl.classList.remove('theory-highlight-pulse');
    }, 2200);
  }

  async function openTheoryToRule(lessonId, explicitHeadingId) {
    const meta = getLessonMeta(lessonId);
    if (!meta) return;

    setTheoryOpen(true, !isMobileViewport());

    if (currentTheoryLessonId !== meta.id) {
      const ok = await renderTheoryForLesson(meta);
      if (!ok) return;
    }

    const bodyEl = document.getElementById('theory-body');
    if (!bodyEl) return;

    let target = null;
    if (explicitHeadingId) {
      target = bodyEl.querySelector('#' + CSS.escape(explicitHeadingId));
    }

    if (!target) {
      const headings = Array.from(bodyEl.querySelectorAll('h2, h3'));
      target = headings.find(function (h) {
        return /common mistakes|частые ошибки/i.test(h.textContent);
      }) || headings.find(function (h) {
        return /spelling|tricky|watch out|pitfall|mistake|тонкости|правописание|исключен|ошибк/i.test(h.textContent);
      }) || headings[0] || null;
    }

    if (target) {
      setTimeout(function () {
        pulseTheoryHeading(target);
      }, 60);
    }
  }

  /* ========================================================================
     EXAM TIMER HELPERS
     ======================================================================== */

  function stopExamTimer() {
    if (examTimerInterval) {
      clearInterval(examTimerInterval);
      examTimerInterval = null;
    }
    const timerEl = document.getElementById('mode-banner-timer');
    if (timerEl) {
      timerEl.hidden = true;
      timerEl.classList.remove('timer-warn');
    }
  }

  function formatTimer(seconds) {
    const s = Math.max(0, Math.floor(seconds));
    const mm = String(Math.floor(s / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    return mm + ':' + ss;
  }

  function startExamTimer(totalSeconds) {
    stopExamTimer();
    examSecondsLeft = totalSeconds;
    const timerEl = document.getElementById('mode-banner-timer');
    if (timerEl) {
      timerEl.hidden = false;
      timerEl.textContent = formatTimer(examSecondsLeft);
      timerEl.classList.toggle('timer-warn', examSecondsLeft <= 120);
    }

    examTimerInterval = setInterval(function () {
      if (mode !== 'exam' || sessionMeta.showingSummary) {
        stopExamTimer();
        return;
      }
      examSecondsLeft -= 1;
      const el = document.getElementById('mode-banner-timer');
      if (el) {
        el.textContent = formatTimer(examSecondsLeft);
        el.classList.toggle('timer-warn', examSecondsLeft <= 120);
      }
      if (examSecondsLeft <= 0) {
        stopExamTimer();
        showToast('Time is up! Showing your Mixed Exam results.', 'amber');
        renderSessionSummary();
      }
    }, 1000);
  }

  /* ========================================================================
     SESSION MANAGEMENT: LESSON / EXAM / MISTAKES / DICTATION
     ======================================================================== */

  /**
   * Open a lesson in the trainer.
   * startMode: 'exact' (reload: saved task or Task 1), true (saved task, else first unsolved),
   *            'restart' (Task 1 of a freshly re-shuffled order), false/undefined (Task 1).
   */
  async function openLesson(lessonId, startMode) {
    const meta = getLessonMeta(lessonId);
    if (!meta) return;

    const mySeq = ++navigationSeq;
    enterTrainerScreen();
    syncHash(lessonRouteHash(meta));
    stopExamTimer();
    if (global.SpeechManager) global.SpeechManager.stop();

    // BUG FIX 1: Capture previous lesson ID BEFORE mutating progress.lastLessonId!
    const prevLessonId = progress.lastLessonId;

    mode = 'lesson';
    currentLessonId = meta.id;
    progress.lastLessonId = meta.id;
    saveProgress();

    closeLessonDropdown();
    closeTasksDropdown();
    updateTopbarLessonInfo();
    updateGlobalStatsUI();

    renderTheoryForLesson(meta);

    const stage = document.getElementById('exercise-stage');
    if (stage) stage.innerHTML = '<div class="loading-state">Loading lesson exercises…</div>';

    try {
      const rawList = await loadLessonExercises(meta.id);
      if (mySeq !== navigationSeq) return;

      if (!rawList.length) {
        sessionItems = [];
        sessionStatus = {};
        sessionIndex = 0;
        sessionMeta.showingSummary = true;
        renderComingSoonState(meta);
        return;
      }

      // Deterministic per-lesson shuffle: mixed order, but STABLE across reloads (seed = lessonId + replayCount)
      const replay = (progress.replayCount && progress.replayCount[meta.id]) || 0;
      const exList = seededShuffle(rawList, meta.id + '#' + replay);

      sessionItems = exList.map(function (ex) {
        return {
          exercise: ex,
          lessonId: meta.id,
          lessonTitle: meta.title,
          lessonNumber: meta.number,
          level: meta.level,
          ruleFile: meta.ruleFile
        };
      });

      sessionStatus = {};
      sessionItems.forEach(function (it, idx) {
        if (progress.completed[it.exercise.id]) {
          sessionStatus[idx] = 'solved';
        } else if (progress.mistakes[it.exercise.id]) {
          sessionStatus[idx] = 'wrong';
        } else {
          sessionStatus[idx] = 'pending';
        }
      });

      let startIdx = 0;
      const hasPerLessonSaved = progress.lastLessonTasks && typeof progress.lastLessonTasks[meta.id] === 'number';
      let savedIdx = hasPerLessonSaved
        ? progress.lastLessonTasks[meta.id]
        : (prevLessonId === meta.id && typeof progress.lastTaskIndex === 'number' ? progress.lastTaskIndex : null);
      // Prefer the saved exercise ID (robust to order changes); fall back to the saved index
      const savedTaskId = isPlainObject(progress.lastLessonTaskIds) ? progress.lastLessonTaskIds[meta.id] : null;
      if (savedTaskId) {
        const byId = sessionItems.findIndex(function (it) { return it.exercise.id === savedTaskId; });
        if (byId !== -1) savedIdx = byId;
      }

      if (startMode === 'exact' && savedIdx !== null && savedIdx >= 0 && savedIdx < sessionItems.length) {
        startIdx = savedIdx;
      } else if (startMode === true) {
        if (savedIdx !== null && savedIdx >= 0 && savedIdx < sessionItems.length) {
          startIdx = savedIdx;
        } else {
          const firstPending = sessionItems.findIndex(function (it) {
            return !progress.completed[it.exercise.id];
          });
          startIdx = firstPending !== -1 ? firstPending : 0;
        }
      }

      sessionIndex = startIdx;
      sessionMeta.showingSummary = false;
      renderCurrentSessionExercise();
      updateGlobalStatsUI();
    } catch (err) {
      if (mySeq !== navigationSeq) return;
      renderLoadError(err);
    }
  }

  async function openExamSetup() {
    const mySeq = ++navigationSeq;
    enterTrainerScreen();
    syncHash('#matrix');
    stopExamTimer();
    closeLessonDropdown();
    closeTasksDropdown();
    if (global.SpeechManager) global.SpeechManager.stop();

    mode = 'exam-setup';
    sessionItems = [];
    sessionIndex = 0;
    sessionStatus = {};
    sessionMeta.showingSummary = true;

    updateTopbarLessonInfo();
    updateGlobalStatsUI();
    renderPracticeChrome();
    updateActionBarState();
    renderExamTheoryLock(
      'Mixed Exam Builder',
      'Select your modules, CEFR level, question count, Strict Mode, and Timer on the right. Once the exam begins, grammar topics stay hidden until answered.'
    );

    const stage = document.getElementById('exercise-stage');
    if (stage) stage.innerHTML = '<div class="loading-state">Loading all exercises for Exam Builder…</div>';

    await loadAllExerciseFiles();
    if (mySeq !== navigationSeq) return;
    pruneOrphanedMistakes();

    if (!stage || !global.AcademyFeatures) return;
    global.AcademyFeatures.renderExamSetupCard(stage, {
      curriculum: curriculum,
      lessonExercisesCache: lessonExercisesCache,
      examHistory: progress.examHistory || [],
      onStart: function (cfg) {
        startMixedExam(cfg);
      },
      onCancel: function () {
        if (flatLessons.length) {
          openLesson(currentLessonId || flatLessons[0].id, 'exact');
        }
      }
    });
  }

  async function startMixedExam(customConfig) {
    const mySeq = ++navigationSeq;
    enterTrainerScreen();
    syncHash('#matrix');
    stopExamTimer();
    closeLessonDropdown();
    closeTasksDropdown();
    if (global.SpeechManager) global.SpeechManager.stop();

    const stage = document.getElementById('exercise-stage');
    if (stage) stage.innerHTML = '<div class="loading-state">Building your randomized Mixed Exam…</div>';

    await loadAllExerciseFiles();
    if (mySeq !== navigationSeq) return;

    const allModIds = curriculum ? curriculum.modules.map(function (m) { return m.id; }) : [];
    const cfg = Object.assign({
      selectedModules: allModIds,
      level: 'all',
      count: 15,
      strict: false,
      timed: false
    }, customConfig || {});
    examConfig = cfg;
    examRecords = {};
    examHistoryRecorded = false;
    examStartedAt = Date.now();

    const pools = [];
    flatLessons.forEach(function (lesson) {
      if (cfg.selectedModules.length && cfg.selectedModules.indexOf(lesson.moduleId) === -1) return;
      if (global.AcademyFeatures && !global.AcademyFeatures.matchesLevelFilter(lesson.level, cfg.level)) return;
      const list = lessonExercisesCache[lesson.id];
      if (Array.isArray(list) && list.length) {
        const shuffled = list.slice().sort(function () { return Math.random() - 0.5; });
        pools.push({ lesson: lesson, items: shuffled });
      }
    });

    if (!pools.length) {
      showToast('No matching exercises for those filters.', 'red');
      openExamSetup();
      return;
    }

    pools.sort(function () { return Math.random() - 0.5; });
    const targetCount = Math.max(1, Number(cfg.count) || 15);
    const picked = [];
    let round = 0;
    while (picked.length < targetCount) {
      let addedThisRound = false;
      for (let p = 0; p < pools.length && picked.length < targetCount; p += 1) {
        const entry = pools[p];
        if (round < entry.items.length) {
          const ex = entry.items[round];
          picked.push({
            exercise: ex,
            lessonId: entry.lesson.id,
            lessonTitle: entry.lesson.title,
            lessonNumber: entry.lesson.number,
            level: entry.lesson.level,
            ruleFile: entry.lesson.ruleFile
          });
          addedThisRound = true;
        }
      }
      if (!addedThisRound) break;
      round += 1;
    }

    picked.sort(function () { return Math.random() - 0.5; });

    mode = 'exam';
    sessionItems = picked;
    sessionIndex = 0;
    sessionStatus = {};
    picked.forEach(function (_, idx) { sessionStatus[idx] = 'pending'; });
    sessionMeta.showingSummary = false;

    updateTopbarLessonInfo();
    updateGlobalStatsUI();

    if (cfg.timed) {
      startExamTimer(picked.length * 60);
    }

    const modeDesc = (cfg.strict ? 'Strict ' : '') + 'Mixed Exam started — ' + picked.length + ' questions!';
    showToast(modeDesc, 'amber');
    renderCurrentSessionExercise();
  }

  async function startMistakesReview(preferredFilter) {
    const mySeq = ++navigationSeq;
    enterTrainerScreen();
    syncHash('#mistakes');
    stopExamTimer();
    closeLessonDropdown();
    closeTasksDropdown();
    if (global.SpeechManager) global.SpeechManager.stop();

    mistakesSubLabel = '';
    const allIds = global.AcademyFeatures
      ? global.AcademyFeatures.getAllMistakeIds(progress)
      : Object.keys(progress.mistakes);

    if (!allIds.length) {
      mode = 'mistakes';
      sessionItems = [];
      sessionIndex = 0;
      sessionStatus = {};
      updateTopbarLessonInfo();
      updateGlobalStatsUI();
      renderEmptyMistakesState();
      return;
    }

    const stage = document.getElementById('exercise-stage');
    if (stage) stage.innerHTML = '<div class="loading-state">Loading your SRS mistakes queue…</div>';

    await loadAllExerciseFiles();
    if (mySeq !== navigationSeq) return;
    pruneOrphanedMistakes();

    const dueIds = global.AcademyFeatures ? global.AcademyFeatures.getDueMistakeIds(progress) : Object.keys(progress.mistakes);
    const remainingAllIds = global.AcademyFeatures ? global.AcademyFeatures.getAllMistakeIds(progress) : Object.keys(progress.mistakes);

    if (!remainingAllIds.length) {
      mode = 'mistakes';
      sessionItems = [];
      sessionIndex = 0;
      sessionStatus = {};
      updateTopbarLessonInfo();
      updateGlobalStatsUI();
      renderEmptyMistakesState();
      return;
    }

    // Default to 'due', fall back to 'all' if 0 due today
    if (preferredFilter === 'due' || preferredFilter === 'all') {
      mistakesFilter = preferredFilter;
    } else {
      mistakesFilter = dueIds.length > 0 ? 'due' : 'all';
    }

    const chosenIds = mistakesFilter === 'due' ? dueIds : remainingAllIds;
    const items = [];
    chosenIds.forEach(function (exId) {
      const rec = progress.mistakes[exId];
      const meta = rec ? getLessonMeta(rec.lessonId) : null;
      if (!meta) return;
      const list = lessonExercisesCache[meta.id] || [];
      const ex = list.find(function (e) { return e.id === exId; });
      if (ex) {
        items.push({
          exercise: ex,
          lessonId: meta.id,
          lessonTitle: meta.title,
          lessonNumber: meta.number,
          level: meta.level,
          ruleFile: meta.ruleFile
        });
      }
    });

    // Sort by earliest review due / highest wrongCount first
    items.sort(function (a, b) {
      const ra = progress.mistakes[a.exercise.id] || {};
      const rb = progress.mistakes[b.exercise.id] || {};
      if ((ra.srsLevel || 0) !== (rb.srsLevel || 0)) return (ra.srsLevel || 0) - (rb.srsLevel || 0);
      return (rb.wrongCount || 1) - (ra.wrongCount || 1);
    });

    mode = 'mistakes';
    sessionItems = items;
    sessionIndex = 0;
    sessionStatus = {};
    items.forEach(function (_, idx) { sessionStatus[idx] = 'wrong'; });
    sessionMeta.showingSummary = false;

    updateTopbarLessonInfo();
    updateGlobalStatsUI();

    if (!items.length) {
      // e.g. user clicked "Due Today" when 0 due today but total > 0
      renderDueAllClearState();
      return;
    }

    renderCurrentSessionExercise();
  }

  async function startWeakestDrill() {
    const mySeq = ++navigationSeq;
    enterTrainerScreen();
    syncHash('#mistakes');
    stopExamTimer();
    closeLessonDropdown();
    closeTasksDropdown();
    if (global.SpeechManager) global.SpeechManager.stop();

    const stage = document.getElementById('exercise-stage');
    if (stage) stage.innerHTML = '<div class="loading-state">Building Weakest Topics 10-question drill…</div>';

    await loadAllExerciseFiles();
    if (mySeq !== navigationSeq) return;
    pruneOrphanedMistakes();

    const weakest = global.AcademyFeatures
      ? global.AcademyFeatures.getWeakestTopics(progress, flatLessons, 5)
      : [];

    if (!weakest.length) {
      showToast('No weak topics yet — try a Mixed Exam first!', 'amber');
      openExamSetup();
      return;
    }

    const picked = [];
    const seen = new Set();

    // 1. Prioritize active mistakes in weakest topics
    weakest.forEach(function (w) {
      const meta = getLessonMeta(w.lessonId);
      const list = lessonExercisesCache[w.lessonId] || [];
      list.forEach(function (ex) {
        if (picked.length < 10 && progress.mistakes[ex.id] && !seen.has(ex.id)) {
          seen.add(ex.id);
          picked.push({
            exercise: ex,
            lessonId: meta.id,
            lessonTitle: meta.title,
            lessonNumber: meta.number,
            level: meta.level,
            ruleFile: meta.ruleFile
          });
        }
      });
    });

    // 2. Fill remaining up to 10 with exercises from those weakest lessons
    weakest.forEach(function (w) {
      const meta = getLessonMeta(w.lessonId);
      const list = (lessonExercisesCache[w.lessonId] || []).slice().sort(function () { return Math.random() - 0.5; });
      list.forEach(function (ex) {
        if (picked.length < 10 && !seen.has(ex.id)) {
          seen.add(ex.id);
          picked.push({
            exercise: ex,
            lessonId: meta.id,
            lessonTitle: meta.title,
            lessonNumber: meta.number,
            level: meta.level,
            ruleFile: meta.ruleFile
          });
        }
      });
    });

    mode = 'mistakes';
    mistakesSubLabel = 'Weakest 10 Drill';
    sessionItems = picked;
    sessionIndex = 0;
    sessionStatus = {};
    picked.forEach(function (it, idx) {
      sessionStatus[idx] = progress.mistakes[it.exercise.id] ? 'wrong' : 'pending';
    });
    sessionMeta.showingSummary = false;

    updateTopbarLessonInfo();
    updateGlobalStatsUI();
    showToast('Drilling ' + picked.length + ' exercises from your weakest topics!', 'amber');
    renderCurrentSessionExercise();
  }

  async function startDictationMode(scope) {
    const mySeq = ++navigationSeq;
    enterTrainerScreen();
    syncHash('#dictation');
    stopExamTimer();
    closeLessonDropdown();
    closeTasksDropdown();
    if (global.SpeechManager) global.SpeechManager.stop();

    if (scope === 'lesson' || scope === 'all') {
      dictationScope = scope;
    }

    const stage = document.getElementById('exercise-stage');
    if (stage) stage.innerHTML = '<div class="loading-state">Loading listening &amp; dictation clips…</div>';

    if (dictationScope === 'lesson' && currentLessonId) {
      await loadLessonExercises(currentLessonId);
    } else {
      await loadAllExerciseFiles();
    }
    if (mySeq !== navigationSeq) return;

    const pool = [];
    const targetLessons = dictationScope === 'lesson' && currentLessonId
      ? [getLessonMeta(currentLessonId)].filter(Boolean)
      : flatLessons;

    targetLessons.forEach(function (lesson) {
      const list = lessonExercisesCache[lesson.id] || [];
      list.forEach(function (ex) {
        if (ex && ex.audioText && String(ex.audioText).trim().length >= 8) {
          pool.push({
            exercise: ex,
            audioText: String(ex.audioText).trim(),
            lessonId: lesson.id,
            lessonTitle: lesson.title,
            lessonNumber: lesson.number,
            level: lesson.level,
            ruleFile: lesson.ruleFile
          });
        }
      });
    });

    if (!pool.length) {
      showToast('No audio sentences found for this selection.', 'red');
      if (flatLessons.length) openLesson(currentLessonId || flatLessons[0].id, 'exact');
      return;
    }

    pool.sort(function () { return Math.random() - 0.5; });
    const picked = pool.slice(0, DICTATION_COUNT);

    mode = 'dictation';
    sessionItems = picked;
    sessionIndex = 0;
    sessionStatus = {};
    picked.forEach(function (_, idx) { sessionStatus[idx] = 'pending'; });
    sessionMeta.showingSummary = false;

    updateTopbarLessonInfo();
    updateGlobalStatsUI();
    renderExamTheoryLock(
      'Listening & Dictation',
      'Listen carefully to each English sentence and type exactly what you hear. Use 0.75× slow playback anytime, then check your answer to reveal the grammar rule!'
    );
    renderCurrentSessionExercise();
  }

  /* ========================================================================
     PRACTICE CHROME & ACTION BAR
     ======================================================================== */

  function renderPracticeChrome() {
    const modeBanner = document.getElementById('mode-banner');
    const modeBannerLabel = document.getElementById('mode-banner-label');
    const pillsWrap = document.getElementById('exercise-pills');
    const typeBadge = document.getElementById('exercise-type-badge');
    const tasksTitle = document.getElementById('tasks-header-title');
    const tasksProgressFill = document.getElementById('tasks-progress-fill');
    const tasksList = document.getElementById('tasks-list');

    if (modeBanner && modeBannerLabel) {
      if (mode === 'exam-setup') {
        modeBanner.hidden = false;
        modeBannerLabel.textContent = 'Exam Builder';
      } else if (mode === 'exam') {
        modeBanner.hidden = false;
        modeBannerLabel.textContent = (examConfig.strict ? 'Strict Exam' : 'Mixed Exam') + ' (' + sessionItems.length + ' Qs)';
      } else if (mode === 'mistakes') {
        modeBanner.hidden = false;
        modeBannerLabel.textContent = mistakesSubLabel || 'Mistakes Review (SRS)';
      } else if (mode === 'dictation') {
        modeBanner.hidden = false;
        modeBannerLabel.textContent = 'Dictation (' + (dictationScope === 'lesson' ? 'Current Lesson' : 'All Topics') + ')';
      } else if (mode === 'review') {
        modeBanner.hidden = false;
        modeBannerLabel.textContent = 'Повтор урока';
      } else if (mode === 'diagnostic') {
        modeBanner.hidden = false;
        modeBannerLabel.textContent = 'Диагностика (' + sessionItems.length + ')';
      } else if (mode === 'translate') {
        modeBanner.hidden = false;
        modeBannerLabel.textContent = 'RU→EN (' + (translationScope === 'lesson' ? 'урок' : 'все темы') + ')';
      } else {
        modeBanner.hidden = true;
      }
    }

    const total = sessionItems.length;
    let solvedCount = 0;
    for (let i = 0; i < total; i += 1) {
      if (sessionStatus[i] === 'solved') solvedCount += 1;
    }

    // Exercise pills (clear aria-selected when showingSummary is true)
    if (pillsWrap) {
      pillsWrap.innerHTML = sessionItems.map(function (_, idx) {
        const st = sessionStatus[idx] || 'pending';
        const isActive = !sessionMeta.showingSummary && idx === sessionIndex;
        const classes = ['ex-pill'];
        if (isActive) classes.push('active');
        if (st === 'solved') classes.push('solved');
        else if (st === 'wrong') classes.push('failed');
        else if (st === 'revealed') classes.push('revealed');
        return '<button type="button" class="' + classes.join(' ') + '" data-task-idx="' + idx + '" role="tab" aria-selected="' + isActive + '">' + (idx + 1) + '</button>';
      }).join('');
    }

    // Active exercise type badge (hidden on summary or exam setup)
    const currentItem = sessionItems[sessionIndex];
    if (typeBadge) {
      if (sessionMeta.showingSummary || mode === 'exam-setup' || !currentItem) {
        typeBadge.hidden = true;
        typeBadge.textContent = '';
      } else if (mode === 'dictation') {
        typeBadge.hidden = false;
        typeBadge.textContent = 'DICTATION';
      } else {
        typeBadge.hidden = false;
        typeBadge.textContent = global.ExerciseEngine.getTypeLabel(currentItem.exercise.type).toUpperCase();
      }
    }

    // Topbar Tasks dropdown pill & header
    const topbarTasksCount = document.getElementById('topbar-tasks-count');
    if (topbarTasksCount) {
      topbarTasksCount.textContent = solvedCount + '/' + total;
    }
    if (tasksTitle) {
      tasksTitle.textContent = 'Tasks (completed ' + solvedCount + ' of ' + total + ')';
    }
    if (tasksProgressFill) {
      const pct = total > 0 ? Math.round((solvedCount / total) * 100) : 0;
      tasksProgressFill.style.width = pct + '%';
    }

    if (tasksList) {
      if (!sessionItems.length) {
        tasksList.innerHTML = '<li class="task-row-empty">No active tasks in this view.</li>';
      } else {
        tasksList.innerHTML = sessionItems.map(function (it, idx) {
          const st = sessionStatus[idx] || 'pending';
          const isActive = !sessionMeta.showingSummary && idx === sessionIndex;
          let iconHtml = '<span class="status-circle"></span>';
          if (st === 'solved') {
            iconHtml = '<span class="status-solved">✓</span>';
          } else if (isActive) {
            iconHtml = '<span class="status-active"></span>';
          } else if (st === 'wrong') {
            iconHtml = '<span class="status-failed"></span>';
          } else if (st === 'revealed') {
            iconHtml = '<span class="status-revealed">•</span>';
          }

          let displayTitle;
          if (mode === 'dictation') {
            displayTitle = st === 'pending'
              ? 'Listening Clip #' + (idx + 1)
              : it.audioText.slice(0, 46) + (it.audioText.length > 46 ? '…' : '');
          } else if (mode === 'exam' && (st === 'pending' || examConfig.strict)) {
            displayTitle = 'Exam Question #' + (idx + 1);
          } else if (mode === 'diagnostic') {
            displayTitle = 'Вопрос ' + (idx + 1) + (it.level ? ' · ' + it.level : '');
          } else {
            displayTitle = it.exercise.taskTitle || ('Task ' + (idx + 1));
          }

          const typeShort = mode === 'dictation'
            ? 'Dictation'
            : global.ExerciseEngine.getTypeLabel(it.exercise.type);

          return (
            '<li class="task-row' + (isActive ? ' active' : '') + (st === 'solved' ? ' solved' : '') + '" data-task-idx="' + idx + '">' +
              '<span class="task-status-icon">' + iconHtml + '</span>' +
              '<span class="task-row-num">' + String(idx + 1).padStart(2, '0') + '</span>' +
              '<span class="task-row-title">' + escapeHtml(displayTitle) + '</span>' +
              '<span class="task-row-type">' + escapeHtml(typeShort) + '</span>' +
            '</li>'
          );
        }).join('');

        const activeRow = tasksList.querySelector('.task-row.active');
        if (activeRow) {
          activeRow.scrollIntoView({ block: 'nearest' });
        }
      }
    }
  }

  function updateActionBarState() {
    const actionBar = document.getElementById('action-bar');
    const btnCheck = document.getElementById('btn-check');
    const btnHint = document.getElementById('btn-hint');
    const btnShow = document.getElementById('btn-show-answer');
    const btnReset = document.getElementById('btn-reset');
    const btnNext = document.getElementById('btn-next');
    const shortcutHint = document.getElementById('shortcut-hint');

    if (!actionBar) return;

    if (sessionMeta.showingSummary || mode === 'exam-setup' || !sessionItems.length) {
      actionBar.hidden = true;
      return;
    }

    actionBar.hidden = false;
    const isLast = sessionIndex >= sessionItems.length - 1;
    const item = sessionItems[sessionIndex];
    const isStrictExam = isStrictMode();
    const isExamLocked = isGradeLocked();
    const noHints = isStrictExam || mode === 'diagnostic';

    let nextLabel = mode === 'dictation' ? 'Next Sentence' : 'Next Task';
    if (isLast && mode === 'exam') {
      nextLabel = 'View Exam Results';
    } else if (isLast && mode === 'mistakes') {
      nextLabel = 'Finish Review';
    } else if (isLast && mode === 'dictation') {
      nextLabel = 'Dictation Summary';
    } else if (isLast && mode === 'lesson') {
      nextLabel = 'Lesson Summary';
    } else if (isLast && (mode === 'review' || mode === 'diagnostic' || mode === 'translate')) {
      nextLabel = 'Результаты';
    }

    if (btnHint) {
      const hasHint = mode === 'dictation' ? true : Boolean(item && (item.exercise.hint || item.exercise.ruTrap));
      btnHint.disabled = noHints || !hasHint || sessionMeta.hintVisible || sessionMeta.checked || isExamLocked;
    }

    if (btnShow) {
      btnShow.disabled = noHints || sessionMeta.checked || isExamLocked;
    }

    if (btnCheck) {
      btnCheck.disabled = false;
      if (sessionMeta.checked || isExamLocked) {
        btnCheck.classList.add('is-next-mode');
        btnCheck.innerHTML =
          '<span>' + escapeHtml(nextLabel) + '</span>' +
          '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
            '<path d="M3.5 8h9M9 4.5L12.5 8 9 11.5"/>' +
          '</svg>';
      } else {
        btnCheck.classList.remove('is-next-mode');
        btnCheck.innerHTML =
          '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
            '<path d="M3 8.5l3.3 3.3L13 4.8"/>' +
          '</svg>' +
          '<span>Check Answer</span>';
      }
    }

    if (btnNext) {
      btnNext.hidden = sessionMeta.checked || isExamLocked;
      const nextSpan = btnNext.querySelector('span');
      if (nextSpan) {
        nextSpan.textContent = isLast ? nextLabel : 'Skip';
      }
    }

    if (shortcutHint) {
      shortcutHint.textContent = (sessionMeta.checked || isExamLocked)
        ? 'Enter for next'
        : 'Enter to check';
    }

    if (btnReset) {
      btnReset.disabled = isExamLocked;
    }

    // Mobile "⋯" overflow menu mirrors Show Answer / Reset / Skip
    const moreShow = document.getElementById('more-show-answer');
    const moreReset = document.getElementById('more-reset');
    const moreSkip = document.getElementById('more-skip');
    if (moreShow && btnShow) moreShow.disabled = btnShow.disabled;
    if (moreReset && btnReset) moreReset.disabled = btnReset.disabled;
    if (moreSkip && btnNext) {
      moreSkip.disabled = Boolean(btnNext.hidden);
      moreSkip.textContent = isLast ? nextLabel : 'Skip →';
    }
    const moreBtn = document.getElementById('btn-more');
    if (moreBtn) {
      const allDisabled = (!moreShow || moreShow.disabled) && (!moreReset || moreReset.disabled) && (!moreSkip || moreSkip.disabled);
      moreBtn.disabled = allDisabled;
      if (allDisabled) closeActionMoreMenu();
    }
  }

  function closeActionMoreMenu() {
    const menu = document.getElementById('action-more-menu');
    const btn = document.getElementById('btn-more');
    if (menu) menu.hidden = true;
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }

  function toggleActionMoreMenu() {
    const menu = document.getElementById('action-more-menu');
    const btn = document.getElementById('btn-more');
    if (!menu || !btn) return;
    const willOpen = menu.hidden;
    menu.hidden = !willOpen;
    btn.setAttribute('aria-expanded', String(willOpen));
  }

  function isLockedGradingMode() {
    return mode === 'exam' || mode === 'review' || mode === 'diagnostic';
  }

  function isStrictMode() {
    return mode === 'exam' && Boolean(examConfig.strict);
  }

  /** True when the current task was already graded in a locked-grading mode (exam/review/diagnostic). */
  function isGradeLocked() {
    return isLockedGradingMode() && (sessionMeta.checked || sessionStatus[sessionIndex] !== 'pending');
  }

  function isCurrentLessonAllSolved() {
    if (mode !== 'lesson' || !sessionItems.length) return false;
    return sessionItems.every(function (it) {
      return Boolean(progress.completed[it.exercise.id]);
    });
  }

  function ensureLessonCompleteBanner(stage) {
    if (!stage || !isCurrentLessonAllSolved()) return;
    if (stage.querySelector('.lesson-complete-banner')) return;

    const meta = getLessonMeta(currentLessonId);
    const nextLesson = meta && flatLessons[meta.flatIndex + 1];
    const banner = document.createElement('div');
    banner.className = 'lesson-complete-banner';
    banner.innerHTML =
      '<div class="lesson-complete-banner-text">' +
        '<svg viewBox="0 0 16 16" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5l3.3 3.3L13 4.8"/></svg>' +
        '<span>All ' + sessionItems.length + ' tasks completed in this lesson!</span>' +
      '</div>' +
      (nextLesson
        ? '<button type="button" class="btn btn-primary" id="banner-next-lesson-btn">Continue to Lesson ' + String(nextLesson.number).padStart(2, '0') + ': ' + escapeHtml(nextLesson.title) + ' →</button>'
        : '<button type="button" class="btn btn-primary" id="banner-exam-btn">Take Mixed Exam →</button>');

    stage.insertBefore(banner, stage.firstChild);

    const nextBtn = banner.querySelector('#banner-next-lesson-btn');
    if (nextBtn && nextLesson) {
      nextBtn.addEventListener('click', function () {
        openLesson(nextLesson.id, true);
      });
    }
    const examBtn = banner.querySelector('#banner-exam-btn');
    if (examBtn) {
      examBtn.addEventListener('click', openExamSetup);
    }
  }

  function buildMistakesRadarBar(stage) {
    if (mode !== 'mistakes' || !global.AcademyFeatures) return;
    const counts = global.AcademyFeatures.getMistakeCounts(progress);
    const weakest = global.AcademyFeatures.getWeakestTopics(progress, flatLessons, 4);

    const bar = document.createElement('div');
    bar.className = 'mistakes-radar-bar';
    bar.innerHTML =
      '<div class="mistakes-radar-top">' +
        '<div class="verbs-filter-chips" id="mistakes-filter-chips">' +
          '<button type="button" class="filter-chip' + (mistakesFilter === 'due' && !mistakesSubLabel ? ' active' : '') + '" data-mfilter="due">Due Today (' + counts.due + ')</button>' +
          '<button type="button" class="filter-chip' + (mistakesFilter === 'all' && !mistakesSubLabel ? ' active' : '') + '" data-mfilter="all">All Mistakes (' + counts.total + ')</button>' +
        '</div>' +
        (weakest.length
          ? '<button type="button" class="btn btn-secondary btn-compact" id="radar-drill-weakest-btn">Drill Weakest 10</button>'
          : '') +
      '</div>' +
      (weakest.length
        ? '<div class="weakest-chips-row">' +
            '<span class="weakest-chips-label">Weakest:</span>' +
            weakest.map(function (w) {
              return '<button type="button" class="weakest-topic-chip" data-open-lesson="' + escapeHtml(w.lessonId) + '" title="Open Lesson ' + w.lessonNumber + '">' +
                '<span>' + String(w.lessonNumber).padStart(2, '0') + ' ' + escapeHtml(w.lessonTitle) + '</span>' +
                '<strong>' + w.mistakeCount + '</strong>' +
              '</button>';
            }).join('') +
          '</div>'
        : '');

    stage.appendChild(bar);

    const filterWrap = bar.querySelector('#mistakes-filter-chips');
    if (filterWrap) {
      filterWrap.addEventListener('click', function (e) {
        const btn = e.target.closest('[data-mfilter]');
        if (!btn) return;
        const val = btn.getAttribute('data-mfilter');
        startMistakesReview(val);
      });
    }

    const drillBtn = bar.querySelector('#radar-drill-weakest-btn');
    if (drillBtn) {
      drillBtn.addEventListener('click', startWeakestDrill);
    }

    bar.querySelectorAll('[data-open-lesson]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const lid = btn.getAttribute('data-open-lesson');
        if (lid) openLesson(lid, true);
      });
    });
  }

  function stopSpeechInput() {
    const eng = global.ExerciseEngine;
    if (eng && typeof eng.stopListening === 'function') {
      try { eng.stopListening(); } catch (_) { /* ignore */ }
    }
  }

  function renderCurrentSessionExercise(options) {
    const opts = options || {};
    if (global.SpeechManager) global.SpeechManager.stop();
    stopSpeechInput();

    const stage = document.getElementById('exercise-stage');
    if (!stage) return;

    if (!sessionItems.length) {
      if (mode === 'mistakes') {
        renderEmptyMistakesState();
      } else {
        stage.innerHTML = '<div class="loading-state">No exercises found for this lesson.</div>';
      }
      renderPracticeChrome();
      updateActionBarState();
      return;
    }

    if (mode === 'dictation') {
      renderCurrentDictationExercise(opts);
      return;
    }

    const item = sessionItems[sessionIndex];
    const ex = item.exercise;
    const alreadyExamGraded = isLockedGradingMode() && Boolean(examRecords[sessionIndex]);
    const strictNow = isStrictMode();

    sessionMeta.hintVisible = false;
    sessionMeta.checked = alreadyExamGraded;
    sessionMeta.revealed = false;
    sessionMeta.hadWrongAttempt = Boolean(opts.preserveWrongAttempt);
    sessionMeta.typoNudged = false;
    sessionMeta.showingSummary = false;

    // Persist exact open task so reload returns to this exact exercise
    if (mode === 'lesson' && currentLessonId) {
      progress.lastLessonId = currentLessonId;
      progress.lastTaskIndex = sessionIndex;
      if (!progress.lastLessonTasks || typeof progress.lastLessonTasks !== 'object') {
        progress.lastLessonTasks = {};
      }
      progress.lastLessonTasks[currentLessonId] = sessionIndex;
      if (!isPlainObject(progress.lastLessonTaskIds)) progress.lastLessonTaskIds = {};
      if (ex && ex.id) progress.lastLessonTaskIds[currentLessonId] = ex.id;
      saveProgress();
    }

    // Update Theory panel depending on mode
    if (mode === 'exam') {
      if (alreadyExamGraded && !strictNow) {
        const meta = getLessonMeta(item.lessonId);
        if (meta) renderTheoryForLesson(meta);
      } else {
        renderExamTheoryLock();
      }
    } else if (mode === 'mistakes' || mode === 'review') {
      const meta = getLessonMeta(item.lessonId);
      if (meta && currentTheoryLessonId !== meta.id) renderTheoryForLesson(meta);
    } else if (mode === 'diagnostic') {
      renderExamTheoryLock('Диагностика уровня', 'Теория скрыта, пока идёт тест — так результат будет честным. После теста вы получите рекомендацию, с какого урока начать.');
    } else if (mode === 'translate') {
      renderExamTheoryLock('Перевод RU→EN', 'Переведите фразу на английский. После проверки откроется правило, к которому она относится.');
    }

    stage.innerHTML = '';

    // Celebratory lesson banner OR Mistakes SRS radar bar
    ensureLessonCompleteBanner(stage);
    buildMistakesRadarBar(stage);

    const card = document.createElement('div');
    card.className = 'exercise-card';

    const showSourceMeta = mode === 'mistakes' || mode === 'review' || (alreadyExamGraded && !strictNow && mode !== 'diagnostic');
    const kickerText = 'Task ' + (sessionIndex + 1) + ' of ' + sessionItems.length;
    const hideTitle = (mode === 'exam' && (!alreadyExamGraded || strictNow)) || mode === 'diagnostic' || (mode === 'translate' && !alreadyExamGraded);
    const titleText = hideTitle
      ? (global.ExerciseEngine.getTypeLabel(ex.type) + ' — ' + (mode === 'diagnostic' ? 'Вопрос ' : 'Question ') + (sessionIndex + 1))
      : (ex.taskTitle || ('Task ' + (sessionIndex + 1)));

    const srsRec = mode === 'mistakes' ? progress.mistakes[ex.id] : null;
    const srsBadgeHtml = srsRec && global.AcademyFeatures
      ? '<span class="srs-pill">' + escapeHtml(global.AcademyFeatures.formatSrsStatus(srsRec)) + '</span>'
      : '';

    const headerEl = document.createElement('div');
    headerEl.className = 'exercise-header';
    headerEl.innerHTML =
      '<div class="exercise-kicker-row">' +
        '<span class="exercise-kicker">' + escapeHtml(kickerText) + '</span>' +
        '<div class="exercise-kicker-tags">' +
          srsBadgeHtml +
          '<span class="exercise-source-tag" id="exercise-source-tag"' + (showSourceMeta ? '' : ' hidden') + '>' +
            'Lesson ' + String(item.lessonNumber).padStart(2, '0') + ': ' + escapeHtml(item.lessonTitle) +
          '</span>' +
        '</div>' +
      '</div>' +
      '<h2 class="exercise-title" id="exercise-card-title">' + escapeHtml(titleText) + '</h2>' +
      '<p class="exercise-instruction">' + escapeHtml(ex.instruction || '') + '</p>';

    if (mode === 'translate') {
      const chips = document.createElement('div');
      chips.className = 'verbs-filter-chips mode-scope-chips';
      chips.id = 'translate-scope-chips';
      chips.innerHTML =
        '<button type="button" class="filter-chip' + (translationScope === 'all' ? ' active' : '') + '" data-tscope="all">Все уроки</button>' +
        (currentLessonId
          ? '<button type="button" class="filter-chip' + (translationScope === 'lesson' ? ' active' : '') + '" data-tscope="lesson">Текущий урок</button>'
          : '');
      chips.addEventListener('click', function (e) {
        const btn = e.target.closest('[data-tscope]');
        if (!btn) return;
        const sc = btn.getAttribute('data-tscope');
        if (sc && sc !== translationScope) startTranslationMode(sc);
      });
      const kickerRow = headerEl.querySelector('.exercise-kicker-row');
      if (kickerRow) kickerRow.appendChild(chips);
    }

    const widgetBox = document.createElement('div');
    widgetBox.className = 'widget-box';
    widgetBox.id = 'active-widget-box';

    const hintSlot = document.createElement('div');
    hintSlot.id = 'hint-slot';
    hintSlot.hidden = true;

    const feedbackSlot = document.createElement('div');
    feedbackSlot.id = 'feedback-slot';
    feedbackSlot.hidden = true;

    card.appendChild(headerEl);
    card.appendChild(widgetBox);
    card.appendChild(hintSlot);
    card.appendChild(feedbackSlot);
    stage.appendChild(card);

    global.ExerciseEngine.renderWidget(ex, widgetBox, {
      onInteraction: function () {
        // BUG FIX 2: Never unlock graded exam/review/diagnostic questions or revealed answers on edit!
        if (isLockedGradingMode()) return;
        if (sessionMeta.revealed) return;
        if (sessionMeta.checked && sessionStatus[sessionIndex] !== 'solved') {
          sessionMeta.checked = false;
          updateActionBarState();
        }
      }
    });

    // If returning to an already-graded exam question, lock & show its recorded state
    if (alreadyExamGraded) {
      const rec = examRecords[sessionIndex];
      if (strictNow) {
        renderStrictRecordedBanner();
      } else {
        renderFeedbackBanner(rec.status === 'solved' ? 'correct' : 'wrong', item, rec.correctDisplay, rec.diffHtml);
      }
    }

    stage.scrollTop = 0;
    renderPracticeChrome();
    updateTopbarLessonInfo();
    updateActionBarState();
  }

  /* ========================================================================
     DICTATION / LISTENING MODE RENDERING & CHECKING
     ======================================================================== */

  function renderCurrentDictationExercise() {
    const stage = document.getElementById('exercise-stage');
    if (!stage) return;

    const item = sessionItems[sessionIndex];
    sessionMeta.hintVisible = false;
    sessionMeta.checked = false;
    sessionMeta.revealed = false;
    sessionMeta.hadWrongAttempt = false;
    sessionMeta.typoNudged = false;
    sessionMeta.showingSummary = false;

    const rateLabel = global.SpeechManager && typeof global.SpeechManager.getRateLabel === 'function'
      ? global.SpeechManager.getRateLabel()
      : '1×';

    stage.innerHTML = '';

    const card = document.createElement('div');
    card.className = 'exercise-card';
    card.innerHTML =
      '<div class="exercise-header">' +
        '<div class="exercise-kicker-row">' +
          '<span class="exercise-kicker">Sentence ' + (sessionIndex + 1) + ' of ' + sessionItems.length + '</span>' +
          '<div class="verbs-filter-chips" id="dictation-scope-chips">' +
            '<button type="button" class="filter-chip' + (dictationScope === 'all' ? ' active' : '') + '" data-dscope="all">All Topics</button>' +
            (currentLessonId
              ? '<button type="button" class="filter-chip' + (dictationScope === 'lesson' ? ' active' : '') + '" data-dscope="lesson">Current Lesson</button>'
              : '') +
          '</div>' +
        '</div>' +
        '<h2 class="exercise-title">Listen &amp; Type What You Hear</h2>' +
        '<p class="exercise-instruction">Press Play (or press L) to listen, toggle 0.75× slow speed if needed, then type the full English sentence.</p>' +
      '</div>' +
      '<div class="widget-box dictation-widget-box" id="active-widget-box">' +
        '<div class="dictation-audio-controls">' +
          '<button type="button" class="btn btn-primary dictation-play-btn" id="dictation-play-btn">' +
            '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
              '<path d="M2.5 6v4h2.8l3.7 3V3L5.3 6H2.5z"/>' +
              '<path d="M11.5 5.3a3.8 3.8 0 0 1 0 5.4"/>' +
              '<path d="M13.5 3.5a6.5 6.5 0 0 1 0 9"/>' +
            '</svg>' +
            '<span>Play Sentence</span>' +
          '</button>' +
          '<button type="button" class="btn btn-secondary dictation-speed-btn' + (rateLabel !== '1×' ? ' active-slow' : '') + '" id="dictation-speed-btn">' +
            (rateLabel === '1×' ? 'Speed: 1× (Normal)' : 'Speed: 0.75× (Slow)') +
          '</button>' +
        '</div>' +
        '<label class="full-text-input-label" for="dictation-input">Type the sentence you hear:</label>' +
        '<input type="text" id="dictation-input" class="full-text-input" placeholder="Type what you hear…" autocomplete="off" spellcheck="false">' +
      '</div>' +
      '<div id="hint-slot" hidden></div>' +
      '<div id="feedback-slot" hidden></div>';

    stage.appendChild(card);

    const scopeWrap = card.querySelector('#dictation-scope-chips');
    if (scopeWrap) {
      scopeWrap.addEventListener('click', function (e) {
        const btn = e.target.closest('[data-dscope]');
        if (!btn) return;
        const sc = btn.getAttribute('data-dscope');
        if (sc && sc !== dictationScope) startDictationMode(sc);
      });
    }

    const playBtn = card.querySelector('#dictation-play-btn');
    if (playBtn) {
      playBtn.addEventListener('click', function () {
        if (global.SpeechManager) {
          const ok = global.SpeechManager.speak(item.audioText, playBtn);
          if (!ok) showToast('Speech synthesis is unavailable in this browser.', 'amber');
        }
      });
    }

    const speedBtn = card.querySelector('#dictation-speed-btn');
    if (speedBtn) {
      speedBtn.addEventListener('click', function () {
        if (global.SpeechManager && typeof global.SpeechManager.toggleRate === 'function') {
          global.SpeechManager.toggleRate();
          syncSpeechUi();
        }
      });
    }

    const input = card.querySelector('#dictation-input');
    if (input) {
      input.addEventListener('input', function () {
        input.classList.remove('input-correct', 'input-wrong');
        if (!sessionMeta.revealed && sessionMeta.checked && sessionStatus[sessionIndex] !== 'solved') {
          sessionMeta.checked = false;
          updateActionBarState();
        }
      });
      setTimeout(function () { input.focus(); }, 30);
    }

    stage.scrollTop = 0;
    renderPracticeChrome();
    updateTopbarLessonInfo();
    updateActionBarState();
  }

  function handleCheckDictation() {
    const item = sessionItems[sessionIndex];
    const input = document.getElementById('dictation-input');
    if (!item || !input) return;

    const typed = input.value.trim();
    if (!typed) {
      showToast('Listen and type the sentence first.', 'amber');
      input.focus();
      return;
    }

    const cmp = global.ExerciseEngine.compareStrings(typed, [item.audioText]);

    if (!cmp.isCorrect && cmp.nearTypo && !sessionMeta.typoNudged && !sessionMeta.revealed) {
      sessionMeta.typoNudged = true;
      renderTypoNudgeBanner();
      input.focus();
      return;
    }

    sessionMeta.checked = true;
    const meta = getLessonMeta(item.lessonId);
    if (meta) renderTheoryForLesson(meta);

    if (cmp.isCorrect) {
      input.classList.remove('input-wrong');
      input.classList.add('input-correct');
      sessionStatus[sessionIndex] = 'solved';
      progress.streak = (progress.streak || 0) + 1;
      if (progress.streak > (progress.bestStreak || 0)) progress.bestStreak = progress.streak;
      if (global.AcademyFeatures) global.AcademyFeatures.recordDailyPractice(progress, 1);
      saveProgress();
      renderFeedbackBanner('correct', item, item.audioText, '');
    } else {
      input.classList.remove('input-correct');
      input.classList.add('input-wrong');
      sessionStatus[sessionIndex] = 'wrong';
      sessionMeta.hadWrongAttempt = true;
      progress.streak = 0;
      saveProgress();
      const diffHtml = global.ExerciseEngine.buildDiffHtml
        ? global.ExerciseEngine.buildDiffHtml(typed, item.audioText)
        : '';
      renderFeedbackBanner('wrong', item, item.audioText, diffHtml);
    }

    renderPracticeChrome();
    updateGlobalStatsUI();
    updateActionBarState();
  }

  function handleDictationHint() {
    const item = sessionItems[sessionIndex];
    const hintSlot = document.getElementById('hint-slot');
    if (!item || !hintSlot) return;

    const words = item.audioText.split(/\s+/);
    const clue = words.map(function (w) {
      return w.length <= 2 ? w : w[0] + '…';
    }).join(' ');

    sessionMeta.hintVisible = true;
    hintSlot.hidden = false;
    hintSlot.innerHTML =
      '<div class="hint-box">' +
        '<span class="hint-box-label">Hint (' + words.length + ' words):</span>' +
        '<span>' + escapeHtml(clue) + '</span>' +
      '</div>';
    updateActionBarState();
  }

  function handleDictationShowAnswer() {
    const item = sessionItems[sessionIndex];
    const input = document.getElementById('dictation-input');
    if (!item || !input) return;

    input.value = item.audioText;
    input.classList.remove('input-wrong');
    input.classList.add('input-correct');
    sessionMeta.checked = true;
    sessionMeta.revealed = true;
    progress.streak = 0;
    if (sessionStatus[sessionIndex] !== 'solved') {
      sessionStatus[sessionIndex] = 'revealed';
    }
    saveProgress();

    const meta = getLessonMeta(item.lessonId);
    if (meta) renderTheoryForLesson(meta);

    renderFeedbackBanner('revealed', item, item.audioText, '');
    renderPracticeChrome();
    updateGlobalStatsUI();
    updateActionBarState();
  }

  /* ========================================================================
     CHECKING, TYPO NUDGE, HINT, SHOW ANSWER, RESET, NEXT
     ======================================================================== */

  function revealExamTopicIfApplicable(item) {
    if (!(mode === 'exam' || mode === 'translate') || isStrictMode()) return;
    const tag = document.getElementById('exercise-source-tag');
    if (tag) tag.hidden = false;
    const titleEl = document.getElementById('exercise-card-title');
    if (titleEl && item.exercise.taskTitle) {
      titleEl.textContent = item.exercise.taskTitle;
    }
    const meta = getLessonMeta(item.lessonId);
    if (meta) {
      renderTheoryForLesson(meta);
    }
  }

  function renderTypoNudgeBanner() {
    const slot = document.getElementById('feedback-slot');
    if (!slot) return;
    slot.hidden = false;
    slot.innerHTML =
      '<div class="feedback-banner typo-nudge">' +
        '<div class="feedback-top">' +
          '<span class="feedback-status">Almost! Check your spelling and try once more — streak preserved.</span>' +
        '</div>' +
      '</div>';
  }

  function renderStrictRecordedBanner() {
    const slot = document.getElementById('feedback-slot');
    if (!slot) return;
    slot.hidden = false;
    slot.innerHTML =
      '<div class="feedback-banner revealed">' +
        '<div class="feedback-top">' +
          '<span class="feedback-status">✓ Answer Recorded (Strict Mode)</span>' +
        '</div>' +
        '<p class="feedback-explanation">Explanations, topics, and full diffs will be revealed together in your final Exam Report.</p>' +
      '</div>';
  }

  function ruTrapHtml(text) {
    if (!text) return '';
    return '<div class="rutrap-callout" role="note">' +
      '<span class="rutrap-label"><span aria-hidden="true">🇷🇺</span> Ловушка</span>' +
      '<span class="rutrap-text">' + escapeHtml(text) + '</span>' +
    '</div>';
  }

  function renderFeedbackBanner(kind, item, correctDisplay, diffHtml, extra) {
    const slot = document.getElementById('feedback-slot');
    if (!slot) return;
    const opts = extra || {};

    const ex = item.exercise || {};
    const audioText = item.audioText || ex.audioText || correctDisplay || '';
    const statusLabel = kind === 'correct'
      ? '✓ Correct! Well done.'
      : kind === 'revealed'
        ? 'Answer Revealed'
        : '✕ Not quite right. Check the rule below.';

    const showAnswerLine = Boolean(correctDisplay);
    const answerLabel = kind === 'correct' ? 'Answer: ' : 'Correct answer: ';
    const showSeeRule = (kind === 'wrong' || kind === 'revealed') && Boolean(item.lessonId);

    slot.hidden = false;
    slot.innerHTML =
      '<div class="feedback-banner ' + kind + '">' +
        '<div class="feedback-top">' +
          '<span class="feedback-status">' + escapeHtml(statusLabel) + '</span>' +
          '<div class="feedback-actions">' +
            (showSeeRule
              ? '<button type="button" class="btn-see-rule" id="feedback-see-rule-btn" title="Open Theory and jump to the rule">' +
                  '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' +
                    '<path d="M2.5 3.2A1.7 1.7 0 0 1 4.2 1.5h9.3v12.2H4.2a1.7 1.7 0 0 0-1.7 1.3V3.2z"/>' +
                    '<path d="M2.5 13a1.7 1.7 0 0 1 1.7-1.5h9.3"/>' +
                  '</svg>' +
                  '<span>See Rule in Theory</span>' +
                '</button>'
              : '') +
            (audioText
              ? '<button type="button" class="btn-audio" id="feedback-listen-btn" title="Listen to correct sentence (L)">' +
                  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' +
                    '<path d="M2.5 6v4h2.8l3.7 3V3L5.3 6H2.5z"/>' +
                    '<path d="M11.5 5.3a3.8 3.8 0 0 1 0 5.4"/>' +
                  '</svg>' +
                  '<span>Listen</span>' +
                '</button>'
              : '') +
          '</div>' +
        '</div>' +
        (kind === 'wrong' && diffHtml
          ? '<div class="feedback-diff-box">' +
              '<span class="feedback-diff-label">Your answer vs Expected:</span>' +
              '<div class="feedback-diff-content">' + diffHtml + '</div>' +
            '</div>'
          : '') +
        (showAnswerLine
          ? '<div class="feedback-correct-answer">' + answerLabel + '<strong>' + escapeHtml(correctDisplay) + '</strong></div>'
          : '') +
        (opts.nudge === 'apostrophe'
          ? '<div class="apostrophe-note feedback-nudge apostrophe-nudge" role="note">Don\'t forget the apostrophe' +
              ((opts.nudgeWords && opts.nudgeWords.length)
                ? ': <strong>' + opts.nudgeWords.map(escapeHtml).join(', ') + '</strong>'
                : (correctDisplay ? ': <strong>' + escapeHtml(correctDisplay) + '</strong>' : '')) +
            '</div>'
          : '') +
        (ex.explanation
          ? '<p class="feedback-explanation">' + escapeHtml(ex.explanation) + '</p>'
          : '') +
        (!isStrictMode() ? ruTrapHtml(ex.ruTrap) : '') +
      '</div>';

    const listenBtn = slot.querySelector('#feedback-listen-btn');
    if (listenBtn && audioText) {
      listenBtn.addEventListener('click', function () {
        if (global.SpeechManager) {
          const ok = global.SpeechManager.speak(audioText, listenBtn);
          if (!ok) showToast('Speech synthesis is unavailable in this browser.', 'amber');
        }
      });
    }

    const seeRuleBtn = slot.querySelector('#feedback-see-rule-btn');
    if (seeRuleBtn && item.lessonId) {
      seeRuleBtn.addEventListener('click', function () {
        openTheoryToRule(item.lessonId);
      });
    }
  }

  function handleCheckAnswer() {
    if (sessionMeta.showingSummary || mode === 'exam-setup' || !sessionItems.length) return;
    if (mode === 'dictation') {
      handleCheckDictation();
      return;
    }

    // Lock already-graded exam/review/diagnostic questions & revealed tasks
    if (isGradeLocked()) return;
    if (sessionMeta.revealed) return;

    const item = sessionItems[sessionIndex];
    const ex = item.exercise;
    const widgetEl = document.getElementById('active-widget-box');
    if (!widgetEl) return;

    const result = global.ExerciseEngine.checkAnswer(ex, widgetEl);
    if (result.empty) {
      if (result.incomplete) {
        showToast(ex.type === 'categorize' ? 'Сначала распределите все элементы.' : 'Сначала соедините все пары.', 'amber');
      } else {
        showToast('Enter or select an answer first.', 'amber');
      }
      return;
    }

    // FEATURE 2: Typo Nudge on first check (non-strict exam)
    const isStrictExam = isStrictMode();
    // Translation / diagnostic items are not part of the lesson banks: never store them
    // in progress.completed or the SRS mistakes queue (they would be pruned as orphans).
    const tracksLessonProgress = mode !== 'translate' && mode !== 'diagnostic';
    if (!result.isCorrect && result.nearTypo && !sessionMeta.typoNudged && !isStrictExam) {
      sessionMeta.typoNudged = true;
      renderTypoNudgeBanner();
      const firstInput = widgetEl.querySelector('input');
      if (firstInput) firstInput.focus();
      return;
    }

    sessionMeta.checked = true;
    hapticFx(result.isCorrect ? 'ok' : 'err');

    if (result.isCorrect) {
      sessionStatus[sessionIndex] = 'solved';
      progress.streak = (progress.streak || 0) + 1;
      if (progress.streak > (progress.bestStreak || 0)) {
        progress.bestStreak = progress.streak;
      }

      if (global.AcademyFeatures) {
        global.AcademyFeatures.recordDailyPractice(progress, 1);
      }

      if (tracksLessonProgress) {
        progress.completed[ex.id] = {
          lessonId: item.lessonId,
          solvedAt: Date.now()
        };
      }

      // SRS advancement: clean first-try solve in Mistakes Review / Lesson / Lesson Review mode
      if ((mode === 'mistakes' || mode === 'lesson' || mode === 'review') && !sessionMeta.revealed && !sessionMeta.hadWrongAttempt && progress.mistakes[ex.id]) {
        if (global.AcademyFeatures) {
          const srsRes = global.AcademyFeatures.advanceMistakeSRS(progress, ex.id);
          if (srsRes) {
            if (srsRes.mastered) {
              showToast('Mastered! Removed from your Mistakes queue.');
            } else {
              showToast('SRS Box ' + (srsRes.nextLevel + 1) + '/4 — next review in ' + srsRes.nextDays + 'd.');
            }
          }
        } else {
          delete progress.mistakes[ex.id];
          showToast('Mastered! Removed from your Mistakes queue.');
        }
      }

      if (isLockedGradingMode()) {
        examRecords[sessionIndex] = {
          status: 'solved',
          userDisplay: result.userDisplay || '',
          correctDisplay: result.correctDisplay || '',
          diffHtml: ''
        };
      }

      saveProgress();
      if (tracksLessonProgress) maybeScheduleLessonReview(item.lessonId);

      if (isStrictExam) {
        renderStrictRecordedBanner();
      } else {
        revealExamTopicIfApplicable(item);
        renderFeedbackBanner('correct', item, result.correctDisplay, '', { nudge: result.nudge, nudgeWords: result.nudgeWords });
        ensureLessonCompleteBanner(document.getElementById('exercise-stage'));

        // Optional Auto-read on correct answer
        if (progress.autoRead && ex.audioText && global.SpeechManager) {
          const listenBtn = document.getElementById('feedback-listen-btn');
          global.SpeechManager.speak(ex.audioText, listenBtn);
        }
      }
    } else {
      sessionMeta.hadWrongAttempt = true;
      sessionStatus[sessionIndex] = 'wrong';
      progress.streak = 0;

      if (!tracksLessonProgress) {
        // no SRS record for translation / diagnostic items
      } else if (global.AcademyFeatures) {
        global.AcademyFeatures.recordMistakeWrong(progress, ex.id, item.lessonId);
      } else {
        const prev = progress.mistakes[ex.id];
        progress.mistakes[ex.id] = {
          lessonId: item.lessonId,
          wrongCount: prev ? (prev.wrongCount || 1) + 1 : 1,
          addedAt: prev ? prev.addedAt : Date.now(),
          srsLevel: 0,
          nextReviewAt: Date.now()
        };
      }

      if (isLockedGradingMode()) {
        examRecords[sessionIndex] = {
          status: 'wrong',
          userDisplay: result.userDisplay || '',
          correctDisplay: result.correctDisplay || '',
          diffHtml: result.diffHtml || ''
        };
      }

      saveProgress();

      if (isStrictExam) {
        renderStrictRecordedBanner();
      } else {
        revealExamTopicIfApplicable(item);
        renderFeedbackBanner('wrong', item, result.correctDisplay, result.diffHtml || '');
      }
    }

    renderPracticeChrome();
    updateTopbarLessonInfo();
    updateGlobalStatsUI();
    updateActionBarState();
  }

  function handleShowHint() {
    if (sessionMeta.showingSummary || mode === 'exam-setup' || !sessionItems.length) return;
    if (isStrictMode() || mode === 'diagnostic') return;
    if (mode === 'dictation') {
      handleDictationHint();
      return;
    }
    const item = sessionItems[sessionIndex];
    const hint = item.exercise.hint;
    const ruTrap = item.exercise.ruTrap;
    const hintSlot = document.getElementById('hint-slot');
    if ((!hint && !ruTrap) || !hintSlot) return;

    sessionMeta.hintVisible = true;
    hapticFx('tap');
    hintSlot.hidden = false;
    hintSlot.innerHTML =
      (hint
        ? '<div class="hint-box">' +
            '<span class="hint-box-label">Hint:</span>' +
            '<span>' + escapeHtml(hint) + '</span>' +
          '</div>'
        : '') +
      ruTrapHtml(ruTrap);
    updateActionBarState();
  }

  function handleShowAnswer() {
    if (sessionMeta.showingSummary || mode === 'exam-setup' || !sessionItems.length) return;
    if (isStrictMode() || mode === 'diagnostic' || isGradeLocked()) return;
    if (sessionMeta.checked && sessionStatus[sessionIndex] === 'solved') return;
    if (mode === 'dictation') {
      handleDictationShowAnswer();
      return;
    }

    const item = sessionItems[sessionIndex];
    const ex = item.exercise;
    const widgetEl = document.getElementById('active-widget-box');
    if (!widgetEl) return;

    const correctDisplay = global.ExerciseEngine.showAnswer(ex, widgetEl);
    sessionMeta.checked = true;
    sessionMeta.revealed = true;
    progress.streak = 0;

    if (sessionStatus[sessionIndex] !== 'solved') {
      sessionStatus[sessionIndex] = isLockedGradingMode() ? 'wrong' : 'revealed';
      if (mode !== 'translate' && !progress.mistakes[ex.id]) {
        if (global.AcademyFeatures) {
          global.AcademyFeatures.recordMistakeWrong(progress, ex.id, item.lessonId);
        } else {
          progress.mistakes[ex.id] = {
            lessonId: item.lessonId,
            wrongCount: 1,
            addedAt: Date.now(),
            srsLevel: 0,
            nextReviewAt: Date.now()
          };
        }
      }
    }

    if (isLockedGradingMode()) {
      examRecords[sessionIndex] = {
        status: 'wrong',
        userDisplay: '(revealed)',
        correctDisplay: correctDisplay || '',
        diffHtml: ''
      };
    }

    saveProgress();
    revealExamTopicIfApplicable(item);
    renderFeedbackBanner('revealed', item, correctDisplay, '');
    renderPracticeChrome();
    updateTopbarLessonInfo();
    updateGlobalStatsUI();
    updateActionBarState();
  }

  function handleResetExercise() {
    if (sessionMeta.showingSummary || mode === 'exam-setup' || !sessionItems.length) return;
    if (isGradeLocked()) return;

    // BUG FIX 2: Keep hadWrongAttempt in Mistakes Review so Reset cannot cheat SRS mastery!
    const preserveWrong = (mode === 'mistakes' || mode === 'lesson') && sessionMeta.hadWrongAttempt;
    renderCurrentSessionExercise({ preserveWrongAttempt: preserveWrong });
  }

  function handleNextTask() {
    if (sessionMeta.showingSummary || mode === 'exam-setup' || !sessionItems.length) return;
    if (sessionIndex < sessionItems.length - 1) {
      sessionIndex += 1;
      renderCurrentSessionExercise();
    } else {
      renderSessionSummary();
    }
  }

  /* ========================================================================
     SUMMARY & EMPTY / ERROR STATES
     ======================================================================== */

  function renderSessionSummary() {
    stopExamTimer();
    sessionMeta.showingSummary = true;
    const stage = document.getElementById('exercise-stage');
    if (!stage) return;

    const total = sessionItems.length;
    let solved = 0;
    let wrong = 0;
    for (let i = 0; i < total; i += 1) {
      if (sessionStatus[i] === 'solved') solved += 1;
      else if (sessionStatus[i] === 'wrong' || sessionStatus[i] === 'revealed') wrong += 1;
    }
    const accuracy = total > 0 ? Math.round((solved / total) * 100) : 0;

    if (mode === 'exam') {
      if (!examHistoryRecorded && total > 0) {
        examHistoryRecorded = true;
        const elapsedSec = Math.max(1, Math.round((Date.now() - examStartedAt) / 1000));
        if (!Array.isArray(progress.examHistory)) progress.examHistory = [];
        progress.examHistory.unshift({
          date: Date.now(),
          solved: solved,
          total: total,
          accuracy: accuracy,
          strict: Boolean(examConfig.strict),
          timed: Boolean(examConfig.timed),
          elapsedSec: elapsedSec
        });
        progress.examHistory = progress.examHistory.slice(0, 5);
        saveProgress();
      }

      const byLesson = {};
      sessionItems.forEach(function (it, idx) {
        if (!byLesson[it.lessonId]) {
          byLesson[it.lessonId] = {
            lessonNumber: it.lessonNumber,
            lessonTitle: it.lessonTitle,
            correct: 0,
            total: 0
          };
        }
        byLesson[it.lessonId].total += 1;
        if (sessionStatus[idx] === 'solved') byLesson[it.lessonId].correct += 1;
      });

      const breakdownHtml = Object.keys(byLesson).map(function (lid) {
        const b = byLesson[lid];
        const color = b.correct === b.total ? 'var(--green)' : (b.correct === 0 ? 'var(--red-soft)' : 'var(--amber)');
        return (
          '<div class="exam-breakdown-row">' +
            '<span>Lesson ' + String(b.lessonNumber).padStart(2, '0') + ': ' + escapeHtml(b.lessonTitle) + '</span>' +
            '<span class="exam-breakdown-score" style="color:' + color + '">' + b.correct + ' / ' + b.total + '</span>' +
          '</div>'
        );
      }).join('');

      // Missed questions review (especially valuable in Strict Mode!)
      const missedRows = sessionItems.map(function (it, idx) {
        if (sessionStatus[idx] === 'solved') return '';
        const rec = examRecords[idx] || {};
        return (
          '<div class="exam-missed-item">' +
            '<div class="exam-missed-head">' +
              '<strong>Q' + (idx + 1) + ' · Lesson ' + String(it.lessonNumber).padStart(2, '0') + ': ' + escapeHtml(it.lessonTitle) + '</strong>' +
              '<button type="button" class="exam-link-btn" data-see-rule="' + escapeHtml(it.lessonId) + '">See Rule</button>' +
            '</div>' +
            (rec.diffHtml
              ? '<div class="feedback-diff-content">' + rec.diffHtml + '</div>'
              : (rec.correctDisplay
                  ? '<div class="exam-missed-ans">Expected: <strong>' + escapeHtml(rec.correctDisplay) + '</strong></div>'
                  : '')) +
            (it.exercise.explanation
              ? '<p class="exam-missed-exp">' + escapeHtml(it.exercise.explanation) + '</p>'
              : '') +
            ruTrapHtml(it.exercise.ruTrap) +
          '</div>'
        );
      }).filter(Boolean).join('');

      const mTotal = Object.keys(progress.mistakes).length;

      stage.innerHTML =
        '<div class="summary-card exam-summary">' +
          '<div class="summary-header">' +
            '<div class="summary-badge-icon">' +
              '<svg viewBox="0 0 16 16" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2l1.8 3.6L14 6.2l-3 2.9.7 4.1L8 11.3 4.3 13.2 5 9.1 2 6.2l4.2-.6L8 2z"/></svg>' +
            '</div>' +
            '<div>' +
              '<h2>Mixed Exam Complete</h2>' +
              '<p>Here is how you performed across your selected grammar topics.</p>' +
            '</div>' +
          '</div>' +
          '<div class="summary-stats-grid">' +
            '<div class="stat-box"><div class="stat-value">' + solved + '/' + total + '</div><div class="stat-label">Correct</div></div>' +
            '<div class="stat-box"><div class="stat-value" style="color:var(--amber)">' + accuracy + '%</div><div class="stat-label">Score</div></div>' +
            '<div class="stat-box"><div class="stat-value" style="color:var(--red-soft)">' + wrong + '</div><div class="stat-label">Missed</div></div>' +
          '</div>' +
          '<div class="exam-breakdown-list">' + breakdownHtml + '</div>' +
          (missedRows
            ? '<div class="exam-missed-section">' +
                '<div class="exam-setup-label">Missed Questions Review</div>' +
                '<div class="exam-missed-list">' + missedRows + '</div>' +
              '</div>'
            : '') +
          '<div class="summary-actions">' +
            '<button type="button" class="btn btn-primary" id="summary-new-exam-btn">New Mixed Exam</button>' +
            (mTotal
              ? '<button type="button" class="btn btn-secondary" id="summary-review-mistakes-btn">Review Mistakes (' + mTotal + ')</button>'
              : '') +
            '<button type="button" class="btn btn-ghost" id="summary-back-lesson-btn">Back to Lessons</button>' +
          '</div>' +
        '</div>';

      stage.querySelector('#summary-new-exam-btn').addEventListener('click', openExamSetup);
      const revBtn = stage.querySelector('#summary-review-mistakes-btn');
      if (revBtn) revBtn.addEventListener('click', function () { startMistakesReview(); });
      stage.querySelector('#summary-back-lesson-btn').addEventListener('click', function () {
        openLesson(currentLessonId || flatLessons[0].id, 'exact');
      });
      stage.querySelectorAll('[data-see-rule]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          openTheoryToRule(btn.getAttribute('data-see-rule'));
        });
      });
    } else if (mode === 'mistakes') {
      const counts = global.AcademyFeatures
        ? global.AcademyFeatures.getMistakeCounts(progress)
        : { due: Object.keys(progress.mistakes).length, total: Object.keys(progress.mistakes).length };

      stage.innerHTML =
        '<div class="summary-card">' +
          '<div class="summary-header">' +
            '<div class="summary-badge-icon">✓</div>' +
            '<div>' +
              '<h2>Mistakes Review Finished</h2>' +
              '<p>' + (counts.total === 0
                ? 'Amazing work — your Mistakes queue is completely clear!'
                : counts.due === 0
                  ? 'All due reviews completed for today! ' + counts.total + ' item' + (counts.total === 1 ? '' : 's') + ' scheduled for later SRS review.'
                  : 'You still have ' + counts.due + ' due item' + (counts.due === 1 ? '' : 's') + ' (' + counts.total + ' total) to review.') + '</p>' +
            '</div>' +
          '</div>' +
          '<div class="summary-actions">' +
            (counts.due > 0
              ? '<button type="button" class="btn btn-primary" id="summary-retry-mistakes-btn">Practice Due (' + counts.due + ')</button>'
              : (counts.total > 0
                  ? '<button type="button" class="btn btn-primary" id="summary-all-mistakes-btn">Practice All (' + counts.total + ')</button>'
                  : '')) +
            '<button type="button" class="btn btn-secondary" id="summary-back-lesson-btn">Return to Current Lesson</button>' +
          '</div>' +
        '</div>';

      const retryBtn = stage.querySelector('#summary-retry-mistakes-btn');
      if (retryBtn) retryBtn.addEventListener('click', function () { startMistakesReview('due'); });
      const allBtn = stage.querySelector('#summary-all-mistakes-btn');
      if (allBtn) allBtn.addEventListener('click', function () { startMistakesReview('all'); });
      stage.querySelector('#summary-back-lesson-btn').addEventListener('click', function () {
        openLesson(currentLessonId || flatLessons[0].id, 'exact');
      });
    } else if (mode === 'dictation') {
      stage.innerHTML =
        '<div class="summary-card">' +
          '<div class="summary-header">' +
            '<div class="summary-badge-icon">🎧</div>' +
            '<div>' +
              '<h2>Dictation Session Complete</h2>' +
              '<p>Great listening practice! Keep training your ear with normal and 0.75× slow playback.</p>' +
            '</div>' +
          '</div>' +
          '<div class="summary-stats-grid">' +
            '<div class="stat-box"><div class="stat-value">' + solved + '/' + total + '</div><div class="stat-label">Accurate</div></div>' +
            '<div class="stat-box"><div class="stat-value" style="color:var(--amber)">' + accuracy + '%</div><div class="stat-label">Accuracy</div></div>' +
            '<div class="stat-box"><div class="stat-value" style="color:var(--blue)">' + (progress.bestStreak || 0) + '</div><div class="stat-label">Best Streak</div></div>' +
          '</div>' +
          '<div class="summary-actions">' +
            '<button type="button" class="btn btn-primary" id="summary-new-dictation-btn">New Dictation Set</button>' +
            '<button type="button" class="btn btn-secondary" id="summary-back-lesson-btn">Back to Lesson</button>' +
          '</div>' +
        '</div>';

      stage.querySelector('#summary-new-dictation-btn').addEventListener('click', function () {
        startDictationMode(dictationScope);
      });
      stage.querySelector('#summary-back-lesson-btn').addEventListener('click', function () {
        openLesson(currentLessonId || flatLessons[0].id, 'exact');
      });
    } else if (mode === 'review') {
      renderReviewSummary(stage, solved, total);
    } else if (mode === 'diagnostic') {
      renderDiagnosticSummary(stage);
    } else if (mode === 'translate') {
      renderTranslationSummary(stage, solved, total, accuracy);
    } else {
      // Lesson summary
      const meta = getLessonMeta(currentLessonId);
      const nextLesson = meta && flatLessons[meta.flatIndex + 1];
      const allDone = solved === total;

      stage.innerHTML =
        '<div class="summary-card">' +
          '<div class="summary-header">' +
            '<div class="summary-badge-icon">' +
              '<svg viewBox="0 0 16 16" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5l3.3 3.3L13 4.8"/></svg>' +
            '</div>' +
            '<div>' +
              '<h2>' + (allDone ? 'Lesson Completed!' : 'Lesson Progress Summary') + '</h2>' +
              '<p>Lesson ' + String(meta.number).padStart(2, '0') + ': ' + escapeHtml(meta.title) + '</p>' +
            '</div>' +
          '</div>' +
          '<div class="summary-stats-grid">' +
            '<div class="stat-box"><div class="stat-value">' + solved + '/' + total + '</div><div class="stat-label">Solved</div></div>' +
            '<div class="stat-box"><div class="stat-value" style="color:var(--amber)">' + accuracy + '%</div><div class="stat-label">Completion</div></div>' +
            '<div class="stat-box"><div class="stat-value" style="color:var(--blue)">' + (progress.bestStreak || 0) + '</div><div class="stat-label">Best Streak</div></div>' +
          '</div>' +
          '<div class="summary-actions">' +
            (nextLesson
              ? '<button type="button" class="btn btn-primary" id="summary-next-lesson-btn">Continue to Lesson ' + String(nextLesson.number).padStart(2, '0') + ': ' + escapeHtml(nextLesson.title) + ' →</button>'
              : '<button type="button" class="btn btn-primary" id="summary-exam-btn">Start Final Mixed Exam →</button>') +
            '<button type="button" class="btn btn-secondary" id="summary-review-lesson-btn">Review Tasks</button>' +
            (allDone ? '<button type="button" class="btn btn-ghost" id="summary-replay-lesson-btn">Пройти ещё раз</button>' : '') +
            '<button type="button" class="btn btn-ghost" id="summary-course-btn">К курсу</button>' +
          '</div>' +
        '</div>';

      const nextBtn = stage.querySelector('#summary-next-lesson-btn');
      if (nextBtn && nextLesson) {
        nextBtn.addEventListener('click', function () {
          openLesson(nextLesson.id, true);
        });
      }
      const examBtn = stage.querySelector('#summary-exam-btn');
      if (examBtn) examBtn.addEventListener('click', openExamSetup);
      stage.querySelector('#summary-review-lesson-btn').addEventListener('click', function () {
        sessionIndex = 0;
        renderCurrentSessionExercise();
      });
      const replayBtn = stage.querySelector('#summary-replay-lesson-btn');
      if (replayBtn) replayBtn.addEventListener('click', function () { replayLesson(meta.id); });
      stage.querySelector('#summary-course-btn').addEventListener('click', function () {
        navigateTo('#course/' + encodeURIComponent(meta.moduleId));
      });
    }

    renderPracticeChrome();
    updateTopbarLessonInfo();
    updateActionBarState();
  }

  function renderDueAllClearState() {
    sessionMeta.showingSummary = true;
    const stage = document.getElementById('exercise-stage');
    if (!stage) return;
    const counts = global.AcademyFeatures
      ? global.AcademyFeatures.getMistakeCounts(progress)
      : { due: 0, total: Object.keys(progress.mistakes).length };

    stage.innerHTML = '';
    buildMistakesRadarBar(stage);

    const card = document.createElement('div');
    card.className = 'summary-card';
    card.innerHTML =
      '<div class="summary-header">' +
        '<div class="summary-badge-icon">✓</div>' +
        '<div>' +
          '<h2>All Due Reviews Completed!</h2>' +
          '<p>You have 0 mistakes due today. ' + counts.total + ' scheduled item' + (counts.total === 1 ? '' : 's') + ' will reappear automatically at your next SRS interval.</p>' +
        '</div>' +
      '</div>' +
      '<div class="summary-actions">' +
        '<button type="button" class="btn btn-primary" id="due-clear-all-btn">Review All Mistakes (' + counts.total + ')</button>' +
        '<button type="button" class="btn btn-secondary" id="due-clear-back-btn">Back to Lesson</button>' +
      '</div>';
    stage.appendChild(card);

    card.querySelector('#due-clear-all-btn').addEventListener('click', function () {
      startMistakesReview('all');
    });
    card.querySelector('#due-clear-back-btn').addEventListener('click', function () {
      openLesson(currentLessonId || flatLessons[0].id, 'exact');
    });

    renderPracticeChrome();
    updateTopbarLessonInfo();
    updateActionBarState();
  }

  function renderEmptyMistakesState() {
    sessionMeta.showingSummary = true;
    const stage = document.getElementById('exercise-stage');
    if (!stage) return;

    stage.innerHTML =
      '<div class="summary-card">' +
        '<div class="summary-header">' +
          '<div class="summary-badge-icon">✓</div>' +
          '<div>' +
            '<h2>No Mistakes to Review</h2>' +
            '<p>Any exercise you answer incorrectly will automatically appear here with Spaced Repetition scheduling (1d → 3d → 7d → Mastered).</p>' +
          '</div>' +
        '</div>' +
        '<div class="summary-actions">' +
          '<button type="button" class="btn btn-primary" id="empty-mistakes-back-btn">Back to Lesson</button>' +
          '<button type="button" class="btn btn-secondary" id="empty-mistakes-exam-btn">Try Mixed Exam</button>' +
        '</div>' +
      '</div>';

    stage.querySelector('#empty-mistakes-back-btn').addEventListener('click', function () {
      openLesson(currentLessonId || flatLessons[0].id, 'exact');
    });
    stage.querySelector('#empty-mistakes-exam-btn').addEventListener('click', openExamSetup);

    renderPracticeChrome();
    updateTopbarLessonInfo();
    updateActionBarState();
  }

  function renderLoadError(err) {
    const stage = document.getElementById('exercise-stage');
    const isFileProtocol = global.location && global.location.protocol === 'file:';
    if (!stage) return;

    stage.innerHTML =
      '<div class="summary-card error-card">' +
        '<h2>Unable to Load Course Data</h2>' +
        '<p>' + escapeHtml(err && err.message ? err.message : 'Unknown error') + '</p>' +
        (isFileProtocol
          ? '<p>Browsers block <code>fetch()</code> requests over <code>file://</code>. Run a local server in this folder (for example: <code>python3 -m http.server 8000</code> and open <code>http://localhost:8000</code>) or deploy directly to <strong>GitHub Pages</strong>.</p>'
          : '<p>Check that all JSON and Markdown files exist inside <code>./data/</code> and <code>./rules/</code>.</p>') +
      '</div>';
    updateActionBarState();
  }

  /* ========================================================================
     HASH ROUTER & SCREEN SWITCHING
     ======================================================================== */

  const STABLE_ROUTE_RE = /^#(dashboard|courses|roadmap|cheatsheet|matrix|mistakes|course\/[^/]+|trainer\/[^/]+\/[^/]+)$/;
  const ROUTE_TITLES = {
    dashboard: 'Моё обучение',
    courses: 'Курсы',
    roadmap: 'Карта обучения',
    cheatsheet: 'Шпаргалка',
    matrix: 'Матрица навыков',
    mistakes: 'Повторение ошибок',
    dictation: 'Диктант',
    diagnostic: 'Диагностика уровня',
    translate: 'Перевод RU→EN',
    review: 'Повтор урока'
  };

  function parseRoute(hash) {
    let raw = String(hash || '').replace(/^#\/?/, '');
    const query = {};
    const qIdx = raw.indexOf('?');
    if (qIdx !== -1) {
      raw.slice(qIdx + 1).split('&').forEach(function (pair) {
        const kv = pair.split('=');
        if (!kv[0]) return;
        try { query[decodeURIComponent(kv[0])] = decodeURIComponent(kv[1] || ''); } catch (_) { /* ignore */ }
      });
      raw = raw.slice(0, qIdx);
    }
    const parts = raw.split('/').filter(function (p) { return p !== ''; }).map(function (p) {
      try { return decodeURIComponent(p); } catch (_) { return p; }
    });
    const name = parts.length ? parts[0] : '';
    return { name: name, params: parts.slice(1), hash: '#' + raw, query: query };
  }

  function isKnownRoute(route) {
    if (!route || !route.name) return false;
    switch (route.name) {
      case 'dashboard':
      case 'courses':
      case 'roadmap':
      case 'cheatsheet':
      case 'matrix':
      case 'mistakes':
      case 'dictation':
      case 'diagnostic':
      case 'translate':
        return true;
      case 'course':
        return Boolean(curriculum && (curriculum.modules || []).some(function (m) { return m.id === route.params[0]; }));
      case 'trainer':
        return Boolean(getLessonMeta(route.params[1]) || getLessonMeta(route.params[0]));
      case 'review':
        return Boolean(getLessonMeta(route.params[0]));
      default:
        return false;
    }
  }

  function lessonRouteHash(meta) {
    return '#trainer/' + encodeURIComponent(meta.moduleId) + '/' + encodeURIComponent(meta.id);
  }

  function rememberRoute(hash) {
    if (!STABLE_ROUTE_RE.test(hash)) return;
    if (progress.lastRoute === hash) return;
    progress.lastRoute = hash;
    saveProgress();
  }

  /** Reflect the active screen/mode in the URL without triggering the router. */
  function syncHash(hash) {
    if (global.location.hash !== hash) {
      try {
        global.history.pushState(null, '', hash);
      } catch (_) {
        // history API unavailable (exotic sandbox): skip URL sync silently
      }
    }
    rememberRoute(hash);
    currentRoute = parseRoute(hash);
  }

  /** Navigate to a hash route. opts.force re-runs the route even if the hash is unchanged. */
  function navigateTo(hash, opts) {
    const o = opts || {};
    if (!hash) return;
    if (global.location.hash === hash) {
      if (o.force || currentRoute.hash !== hash) handleRoute(parseRoute(hash));
      return;
    }
    if (o.replace) {
      try {
        global.history.replaceState(null, '', hash);
      } catch (_) { /* ignore */ }
      handleRoute(parseRoute(hash));
      return;
    }
    global.location.hash = hash; // fires hashchange -> handleRoute
  }

  function setDocumentTitle(label) {
    document.title = (label ? label + ' — ' : '') + 'English Grammar Academy';
  }

  function updateTopnavActive(routeName) {
    const map = { course: 'courses' };
    const key = map[routeName] || routeName;
    document.querySelectorAll('#topnav .topnav-link').forEach(function (a) {
      const on = a.getAttribute('data-nav') === key;
      a.classList.toggle('active', on);
      if (on) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    const myBtn = document.getElementById('my-learning-btn');
    if (myBtn) myBtn.classList.toggle('active-mode', routeName === 'dashboard');
  }

  function enterTrainerScreen() {
    viewSeq += 1; // cancel any pending app-screen render
    if (currentScreen === 'trainer') return;
    currentScreen = 'trainer';
    document.body.classList.add('screen-trainer');
    document.body.classList.remove('screen-app');
    const sv = document.getElementById('screen-view');
    const ws = document.getElementById('workspace');
    if (sv) sv.hidden = true;
    if (ws) ws.hidden = false;
    updateTopnavActive(null);
    applyLayoutPreferences();
  }

  function showAppScreen() {
    navigationSeq += 1; // cancel any pending trainer load
    stopExamTimer();
    stopSpeechInput();
    if (global.SpeechManager) global.SpeechManager.stop();
    closeLessonDropdown();
    closeTasksDropdown();
    closeActionMoreMenu();
    if (currentScreen !== 'app') {
      currentScreen = 'app';
      document.body.classList.add('screen-app');
      document.body.classList.remove('screen-trainer');
      const ws = document.getElementById('workspace');
      if (ws) ws.hidden = true;
      const backdrop = document.getElementById('theory-backdrop');
      if (backdrop) backdrop.hidden = true;
    }
    const sv = document.getElementById('screen-view');
    if (sv) sv.hidden = false;
  }

  function handleRoute(route) {
    if (!curriculum || !flatLessons.length) return;
    closeLessonDropdown();
    closeTasksDropdown();
    closeActionMoreMenu();

    // Command palette deep links: #dashboard?start=diagnostic|translate|review
    if (route.query && route.query.start) {
      const start = route.query.start;
      if (start === 'diagnostic' || start === 'translate') {
        navigateTo('#' + start, { replace: true });
        return;
      }
      if (start === 'review') {
        const due = getDueReviewIds();
        if (due.length) {
          navigateTo('#review/' + encodeURIComponent(due[0]), { replace: true });
        } else {
          showToast('Сегодня нет уроков для повтора.', 'amber');
          navigateTo('#dashboard', { replace: true });
        }
        return;
      }
    }

    if (!isKnownRoute(route)) {
      navigateTo('#dashboard', { replace: true });
      return;
    }
    currentRoute = route;
    setDocumentTitle(ROUTE_TITLES[route.name] || '');

    switch (route.name) {
      case 'dashboard':
      case 'courses':
      case 'roadmap':
      case 'cheatsheet':
      case 'course':
        renderAppRoute(route);
        return;
      case 'trainer': {
        const meta = getLessonMeta(route.params[1]) || getLessonMeta(route.params[0]);
        setDocumentTitle(meta ? meta.title : '');
        if (currentScreen === 'trainer' && mode === 'lesson' && currentLessonId === meta.id && sessionItems.length && !sessionMeta.showingSummary) {
          rememberRoute(lessonRouteHash(meta));
          return;
        }
        openLesson(meta.id, true);
        return;
      }
      case 'matrix':
        openExamSetup();
        return;
      case 'mistakes':
        startMistakesReview();
        return;
      case 'dictation':
        startDictationMode(dictationScope);
        return;
      case 'diagnostic':
        startDiagnostic();
        return;
      case 'translate':
        startTranslationMode();
        return;
      case 'review':
        startLessonReview(route.params[0]);
        return;
      default:
        navigateTo('#dashboard', { replace: true });
    }
  }

  function exitCurrentMode() {
    if (mode === 'review' && reviewLessonId) {
      const meta = getLessonMeta(reviewLessonId);
      navigateTo(meta ? '#course/' + encodeURIComponent(meta.moduleId) : '#dashboard');
      return;
    }
    if (mode === 'diagnostic' || mode === 'translate') {
      navigateTo('#dashboard');
      return;
    }
    if (currentLessonId && getLessonMeta(currentLessonId)) {
      openLesson(currentLessonId, 'exact');
    } else {
      navigateTo('#dashboard');
    }
  }

  /* ========================================================================
     APP SCREENS (Dashboard / Courses / Course / Roadmap / Cheatsheet)
     ======================================================================== */

  let cheatsheetState = { status: 'loading', html: '', lang: 'en' };

  function lessonStats(lessonId) {
    const meta = getLessonMeta(lessonId);
    const list = lessonExercisesCache[lessonId];
    const total = Array.isArray(list) ? list.length : 0;
    let done = 0;
    if (total) {
      list.forEach(function (ex) {
        if (ex && progress.completed[ex.id]) done += 1;
      });
    }
    const st = meta ? exerciseFileState[meta.exerciseFile] : 'failed';
    const available = st === 'failed' ? false : (st === 'ok' ? total > 0 : true);
    return { done: done, total: total, available: available };
  }

  function isLessonComplete(lessonId) {
    const s = lessonStats(lessonId);
    return s.total > 0 && s.done >= s.total;
  }

  function moduleStats(moduleId) {
    const lessons = flatLessons.filter(function (l) { return l.moduleId === moduleId; });
    let done = 0;
    let total = 0;
    let available = false;
    let lessonsDone = 0;
    lessons.forEach(function (l) {
      const s = lessonStats(l.id);
      done += s.done;
      total += s.total;
      if (s.available) available = true;
      if (s.total > 0 && s.done >= s.total) lessonsDone += 1;
    });
    return { done: done, total: total, available: available, lessonsDone: lessonsDone, lessonsTotal: lessons.length };
  }

  function resumeLesson() {
    if (!flatLessons.length) return null;
    const last = progress.lastLessonId ? getLessonMeta(progress.lastLessonId) : null;
    const start = last ? last.flatIndex : 0;
    for (let k = 0; k < flatLessons.length; k += 1) {
      const l = flatLessons[(start + k) % flatLessons.length];
      if (lessonStats(l.id).available && !isLessonComplete(l.id)) return l;
    }
    return last || flatLessons[0];
  }

  function moduleResumeLesson(moduleId) {
    const lessons = flatLessons.filter(function (l) { return l.moduleId === moduleId; });
    if (!lessons.length) return null;
    const last = progress.lastLessonId ? getLessonMeta(progress.lastLessonId) : null;
    if (last && last.moduleId === moduleId && lessonStats(last.id).available && !isLessonComplete(last.id)) return last;
    const next = lessons.find(function (l) { return lessonStats(l.id).available && !isLessonComplete(l.id); });
    return next || lessons[0];
  }

  function reviewInfo(lessonId) {
    const rec = progress.lessonReviews && progress.lessonReviews[lessonId];
    if (!rec) return null;
    if ((Number(rec.box) || 0) >= 4) return { status: 'mastered', days: 0 };
    const d = daysUntil(rec.due);
    return d <= 0 ? { status: 'due', days: d } : { status: 'scheduled', days: d };
  }

  function getDueReviewIds() {
    const fn = featureFn('getDueLessonReviews');
    let ids = null;
    if (fn) {
      try { ids = fn(progress); } catch (_) { ids = null; }
    }
    if (!Array.isArray(ids)) {
      ids = Object.keys(progress.lessonReviews || {}).filter(function (lid) {
        const info = reviewInfo(lid);
        return info && info.status === 'due';
      }).sort(function (a, b) {
        return daysUntil(progress.lessonReviews[a].due) - daysUntil(progress.lessonReviews[b].due);
      });
    }
    return ids.filter(function (lid) { return Boolean(getLessonMeta(lid)); });
  }

  function getUpcomingReviews() {
    return Object.keys(progress.lessonReviews || {}).map(function (lid) {
      const info = reviewInfo(lid);
      return info && info.status === 'scheduled' && getLessonMeta(lid) ? { lessonId: lid, days: info.days } : null;
    }).filter(Boolean).sort(function (a, b) { return a.days - b.days; });
  }

  function getMistakeCountsSafe() {
    const fn = featureFn('getMistakeCounts');
    if (fn) return fn(progress);
    const n = Object.keys(progress.mistakes || {}).length;
    return { due: n, total: n };
  }

  function buildViewCtx() {
    return {
      curriculum: curriculum,
      flatLessons: flatLessons,
      progress: progress,
      escapeHtml: escapeHtml,
      lessonStats: lessonStats,
      moduleStats: moduleStats,
      totals: getOverallTotals,
      resumeLesson: resumeLesson,
      moduleResumeLesson: moduleResumeLesson,
      reviewInfo: reviewInfo,
      dueReviews: getDueReviewIds,
      upcomingReviews: getUpcomingReviews,
      mistakeCounts: getMistakeCountsSafe,
      todayCount: function () {
        const fn = featureFn('getTodayCount');
        return fn ? (Number(fn(progress)) || 0) : 0;
      },
      dailyGoal: function () { return Number(progress.dailyGoal) || 15; },
      dailyStreak: function () {
        const fn = featureFn('getDailyStreak');
        return fn ? (Number(fn(progress)) || 0) : 0;
      },
      heatmapCells: function (weeks) {
        const fn = featureFn('buildHeatmapCells');
        try { return fn ? fn(progress, weeks) : []; } catch (_) { return []; }
      }
    };
  }

  function drawAppView(route) {
    const container = document.getElementById('screen-view');
    if (!container) return;
    const views = global.AcademyViews;
    if (!views) {
      container.innerHTML = '<div class="app-page"><div class="summary-card error-card"><h2>Interface failed to load</h2><p>js/views.js is missing.</p></div></div>';
      return;
    }
    const ctx = buildViewCtx();
    switch (route.name) {
      case 'dashboard':
        views.renderDashboard(container, ctx);
        break;
      case 'courses':
        views.renderCourses(container, ctx);
        break;
      case 'course':
        views.renderCourse(container, ctx, route.params[0]);
        {
          const mod = (curriculum.modules || []).find(function (m) { return m.id === route.params[0]; });
          if (mod) setDocumentTitle(String(mod.title).replace(/^\s*\d+\.\s*/, ''));
        }
        break;
      case 'roadmap':
        views.renderRoadmap(container, ctx);
        break;
      case 'cheatsheet':
        views.renderCheatsheet(container, ctx, cheatsheetState);
        break;
      default:
        break;
    }
  }

  async function renderAppRoute(route) {
    showAppScreen();
    const mySeq = ++viewSeq;
    rememberRoute(route.hash);
    updateTopnavActive(route.name);
    updateGlobalStatsUI();

    const container = document.getElementById('screen-view');
    drawAppView(route);
    if (container) container.scrollTop = 0;

    if (route.name === 'cheatsheet') {
      loadCheatsheet(mySeq);
      return;
    }

    const needsLoad = (curriculum.modules || []).some(function (m) {
      return !exerciseFileState[m.exerciseFile];
    });
    if (!needsLoad) return;
    await loadAllExerciseFiles();
    if (mySeq !== viewSeq || currentScreen !== 'app') return;
    pruneOrphanedMistakes();
    backfillLessonReviews();
    const prevScroll = container ? container.scrollTop : 0;
    drawAppView(route);
    if (container) container.scrollTop = prevScroll;
    updateGlobalStatsUI();
  }

  /** Re-render the visible app screen (e.g. after settings / backup changes). */
  function refreshAppScreen() {
    if (currentScreen !== 'app' || !curriculum) return;
    const container = document.getElementById('screen-view');
    const prevScroll = container ? container.scrollTop : 0;
    drawAppView(currentRoute);
    if (container) container.scrollTop = prevScroll;
    updateGlobalStatsUI();
  }

  async function loadCheatsheet(mySeq) {
    const lang = progress.theoryLang === 'ru' ? 'ru' : 'en';
    const extras = (curriculum && curriculum.extras) || {};
    const enPath = extras.cheatsheetFile || 'rules/cheatsheet.md';
    const ruPath = extras.cheatsheetFileRu || 'rules/ru/cheatsheet.md';
    cheatsheetState = { status: 'loading', html: '', lang: lang };
    drawAppView(currentRoute);

    const candidates = lang === 'ru' ? [ruPath, enPath] : [enPath];
    let md = null;
    for (let i = 0; i < candidates.length && md === null; i += 1) {
      const path = candidates[i];
      if (ruleCache[path]) {
        md = ruleCache[path];
        break;
      }
      try {
        md = await fetchText(path);
        ruleCache[path] = md;
      } catch (_) {
        md = null;
      }
    }
    if (mySeq !== viewSeq || currentScreen !== 'app' || currentRoute.name !== 'cheatsheet') return;
    cheatsheetState = md !== null && global.MarkdownParser
      ? { status: 'ok', html: global.MarkdownParser.render(md), lang: lang }
      : { status: 'missing', html: '', lang: lang };
    drawAppView(currentRoute);
  }

  function runViewAction(action, arg, el) {
    switch (action) {
      case 'review':
        if (arg) navigateTo('#review/' + encodeURIComponent(arg));
        break;
      case 'replay':
        if (arg) replayLesson(arg);
        break;
      case 'module-exam':
        if (arg) startModuleExam(arg);
        break;
      case 'verbs':
        if (global.IrregularVerbs) global.IrregularVerbs.open();
        break;
      case 'stats':
        if (global.AcademyFeatures) global.AcademyFeatures.openStatsModal();
        break;
      case 'haptics':
        progress.haptics = Boolean(el && el.checked);
        saveProgress();
        syncHaptics();
        if (progress.haptics) hapticFx('tap');
        showToast(progress.haptics ? 'Вибрация включена' : 'Вибрация выключена');
        break;
      case 'theory-lang':
        setTheoryLang(arg === 'ru' ? 'ru' : 'en').then(refreshAppScreen);
        break;
      case 'cheatsheet-lang':
        setTheoryLang(arg === 'ru' ? 'ru' : 'en').then(function () {
          if (currentRoute.name === 'cheatsheet') loadCheatsheet(viewSeq);
        });
        break;
      case 'print':
        try { global.print(); } catch (_) { /* ignore */ }
        break;
      default:
        break;
    }
  }

  function startModuleExam(moduleId) {
    const mod = curriculum && (curriculum.modules || []).find(function (m) { return m.id === moduleId; });
    if (!mod) return;
    startMixedExam({
      selectedModules: [mod.id],
      level: 'all',
      count: 15,
      strict: false,
      timed: false
    });
  }

  /** «Пройти ещё раз»: new deterministic order (replayCount + 1) and start at Task 1. */
  function replayLesson(lessonId) {
    const meta = getLessonMeta(lessonId);
    if (!meta) return;
    if (!isPlainObject(progress.replayCount)) progress.replayCount = {};
    progress.replayCount[meta.id] = (Number(progress.replayCount[meta.id]) || 0) + 1;
    if (progress.lastLessonTasks) delete progress.lastLessonTasks[meta.id];
    if (isPlainObject(progress.lastLessonTaskIds)) delete progress.lastLessonTaskIds[meta.id];
    saveProgress();
    showToast('Задания перемешаны — начинаем с первого');
    openLesson(meta.id, 'restart');
  }

  function makeSessionItem(meta, ex, extra) {
    return Object.assign({
      exercise: ex,
      lessonId: meta ? meta.id : null,
      lessonTitle: meta ? meta.title : '',
      lessonNumber: meta ? meta.number : 0,
      level: meta ? meta.level : '',
      ruleFile: meta ? meta.ruleFile : ''
    }, extra || {});
  }

  function resetSessionForMode(newMode) {
    stopExamTimer();
    closeLessonDropdown();
    closeTasksDropdown();
    closeActionMoreMenu();
    if (global.SpeechManager) global.SpeechManager.stop();
    mode = newMode;
    sessionItems = [];
    sessionIndex = 0;
    sessionStatus = {};
    examRecords = {};
    sessionMeta.showingSummary = true;
    renderPracticeChrome();
    updateActionBarState();
    updateTopbarLessonInfo();
    updateGlobalStatsUI();
  }

  function renderInfoCard(stage, title, text, buttons) {
    stage.innerHTML =
      '<div class="summary-card">' +
        '<div class="summary-header">' +
          '<div class="summary-badge-icon">⏳</div>' +
          '<div><h2>' + escapeHtml(title) + '</h2><p>' + escapeHtml(text) + '</p></div>' +
        '</div>' +
        '<div class="summary-actions">' +
          buttons.map(function (b, i) {
            return '<button type="button" class="btn ' + (i === 0 ? 'btn-primary' : 'btn-secondary') + '" data-info-btn="' + i + '">' + escapeHtml(b.label) + '</button>';
          }).join('') +
        '</div>' +
      '</div>';
    stage.querySelectorAll('[data-info-btn]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const b = buttons[Number(btn.getAttribute('data-info-btn'))];
        if (b && b.onClick) b.onClick();
      });
    });
  }

  function renderComingSoonState(meta) {
    const stage = document.getElementById('exercise-stage');
    sessionMeta.showingSummary = true;
    if (stage) {
      renderInfoCard(stage, 'Скоро', 'Задания для урока «' + (meta ? meta.title : '') + '» ещё готовятся. Теория уже доступна слева.', [
        { label: 'К курсу', onClick: function () { navigateTo(meta ? '#course/' + encodeURIComponent(meta.moduleId) : '#courses'); } },
        { label: 'Моё обучение', onClick: function () { navigateTo('#dashboard'); } }
      ]);
    }
    renderPracticeChrome();
    updateTopbarLessonInfo();
    updateActionBarState();
  }

  function renderExtrasMissing(title) {
    const stage = document.getElementById('exercise-stage');
    sessionMeta.showingSummary = true;
    if (stage) {
      renderInfoCard(stage, title + ': скоро', 'Этот режим появится, как только будут готовы данные. Загляните чуть позже!', [
        { label: 'Моё обучение', onClick: function () { navigateTo('#dashboard'); } }
      ]);
    }
    renderPracticeChrome();
    updateTopbarLessonInfo();
    updateActionBarState();
  }

  async function loadExtrasJson(key, fallbackPath) {
    const path = (curriculum && curriculum.extras && curriculum.extras[key]) || fallbackPath;
    if (extrasCache[path]) return extrasCache[path];
    const data = await fetchJson(path);
    extrasCache[path] = data;
    return data;
  }

  /* ========================================================================
     LESSON REVIEWS (spaced lesson repetition: 3 → 7 → 14 → 30 days)
     ======================================================================== */

  function fallbackScheduleLessonReview(lessonId) {
    if (!isPlainObject(progress.lessonReviews)) progress.lessonReviews = {};
    if (progress.lessonReviews[lessonId]) return;
    progress.lessonReviews[lessonId] = {
      box: 0,
      due: addDaysKey(LESSON_REVIEW_FALLBACK_INTERVALS[0]),
      lastScore: null,
      history: []
    };
  }

  function scheduleReview(lessonId) {
    const fn = featureFn('scheduleLessonReview');
    if (fn) {
      try {
        fn(progress, lessonId);
      } catch (_) {
        fallbackScheduleLessonReview(lessonId);
      }
    } else {
      fallbackScheduleLessonReview(lessonId);
    }
    if (!isPlainObject(progress.lessonReviews)) progress.lessonReviews = {};
  }

  /** Call after a task is solved: schedules the first lesson review when the lesson is 100% complete for the first time. */
  function maybeScheduleLessonReview(lessonId) {
    if (!lessonId) return;
    const list = lessonExercisesCache[lessonId];
    if (!Array.isArray(list) || !list.length) return;
    if (!list.every(function (ex) { return Boolean(progress.completed[ex.id]); })) return;
    if (progress.lessonReviews && progress.lessonReviews[lessonId]) return;
    scheduleReview(lessonId);
    if (progress.lessonReviews && progress.lessonReviews[lessonId]) {
      saveProgress();
      showToast('Урок пройден — повтор через 3 дня');
    }
  }

  /** Silently schedule reviews for lessons completed before lesson reviews existed (v8 users). */
  function backfillLessonReviews() {
    let changed = false;
    flatLessons.forEach(function (l) {
      if (progress.lessonReviews && progress.lessonReviews[l.id]) return;
      if (!isLessonComplete(l.id)) return;
      scheduleReview(l.id);
      changed = true;
    });
    if (changed) saveProgress();
  }

  function fallbackRecordReview(lessonId, correct, total) {
    if (!isPlainObject(progress.lessonReviews)) progress.lessonReviews = {};
    const rec = progress.lessonReviews[lessonId] || { box: 0, due: dateKey(new Date()), lastScore: null, history: [] };
    const score = total > 0 ? correct / total : 0;
    const passed = score >= 0.8;
    rec.box = passed ? Math.min(4, (Number(rec.box) || 0) + 1) : 0;
    const mastered = rec.box >= 4;
    const nextDays = mastered ? null : (passed ? LESSON_REVIEW_FALLBACK_INTERVALS[rec.box] : 1);
    if (!mastered) rec.due = addDaysKey(nextDays);
    rec.lastScore = Math.round(score * 100);
    rec.history = (Array.isArray(rec.history) ? rec.history : []).concat([{ date: dateKey(new Date()), correct: correct, total: total }]).slice(-20);
    progress.lessonReviews[lessonId] = rec;
    return { passed: passed, nextDays: nextDays, mastered: mastered };
  }

  async function startLessonReview(lessonId) {
    const meta = getLessonMeta(lessonId);
    if (!meta) {
      navigateTo('#dashboard', { replace: true });
      return;
    }
    const mySeq = ++navigationSeq;
    enterTrainerScreen();
    syncHash('#review/' + encodeURIComponent(meta.id));
    resetSessionForMode('review');
    reviewLessonId = meta.id;
    currentLessonId = meta.id;
    reviewRecorded = false;
    reviewResult = null;
    updateTopbarLessonInfo();

    const stage = document.getElementById('exercise-stage');
    if (stage) stage.innerHTML = '<div class="loading-state">Готовим повтор урока…</div>';
    renderTheoryForLesson(meta);

    const list = await loadLessonExercises(meta.id);
    if (mySeq !== navigationSeq) return;
    if (!list.length) {
      renderComingSoonState(meta);
      return;
    }

    const picked = randomShuffle(list).slice(0, REVIEW_TASK_COUNT);
    sessionItems = picked.map(function (ex) { return makeSessionItem(meta, ex); });
    sessionStatus = {};
    sessionItems.forEach(function (_, idx) { sessionStatus[idx] = 'pending'; });
    sessionIndex = 0;
    sessionMeta.showingSummary = false;

    updateTopbarLessonInfo();
    updateGlobalStatsUI();
    showToast('Повтор урока: ' + sessionItems.length + ' заданий, засчитывается первая попытка', 'amber');
    renderCurrentSessionExercise();
  }

  function renderReviewSummary(stage, solved, total) {
    const meta = getLessonMeta(reviewLessonId);
    if (!reviewRecorded && meta && total > 0) {
      reviewRecorded = true;
      const fn = featureFn('recordLessonReviewResult');
      let res = null;
      if (fn) {
        try { res = fn(progress, meta.id, solved, total); } catch (_) { res = null; }
      }
      if (!res || typeof res !== 'object') res = fallbackRecordReview(meta.id, solved, total);
      reviewResult = res;
      saveProgress();
      hapticFx(res.passed ? 'ok' : 'err');
    }
    const res = reviewResult || { passed: false, nextDays: 1, mastered: false };
    const pctScore = total > 0 ? Math.round((solved / total) * 100) : 0;
    let message;
    if (res.mastered) {
      message = 'Урок закреплён — больше повторять его не нужно. 🎉';
    } else if (res.passed) {
      message = 'Отлично! Следующий повтор через ' + (global.AcademyViews ? global.AcademyViews.countLabel(res.nextDays || 0, ['день', 'дня', 'дней']) : (res.nextDays + ' дн.')) + '.';
    } else {
      message = 'Нужно 80% для перехода на следующий интервал. Повторим ' + ((res.nextDays || 1) <= 1 ? 'завтра' : 'через ' + res.nextDays + ' дн.') + '.';
    }
    const nextDue = getDueReviewIds().filter(function (lid) { return lid !== reviewLessonId; });

    stage.innerHTML =
      '<div class="summary-card">' +
        '<div class="summary-header">' +
          '<div class="summary-badge-icon">' + (res.passed ? '✓' : '↻') + '</div>' +
          '<div>' +
            '<h2>' + (res.passed ? 'Повтор пройден!' : 'Стоит повторить ещё раз') + '</h2>' +
            '<p>' + (meta ? 'Урок ' + String(meta.number).padStart(2, '0') + ': ' + escapeHtml(meta.title) : '') + '</p>' +
          '</div>' +
        '</div>' +
        '<div class="summary-stats-grid">' +
          '<div class="stat-box"><div class="stat-value">' + solved + '/' + total + '</div><div class="stat-label">Верно</div></div>' +
          '<div class="stat-box"><div class="stat-value" style="color:var(--amber)">' + pctScore + '%</div><div class="stat-label">Результат</div></div>' +
          '<div class="stat-box"><div class="stat-value" style="color:var(--blue)">' + (res.mastered ? '★' : (res.nextDays != null ? res.nextDays + ' дн.' : '—')) + '</div><div class="stat-label">Следующий повтор</div></div>' +
        '</div>' +
        '<p class="review-result-msg">' + escapeHtml(message) + '</p>' +
        '<div class="summary-actions">' +
          (nextDue.length
            ? '<button type="button" class="btn btn-primary" id="review-next-due-btn">Следующий повтор (' + nextDue.length + ')</button>'
            : '<button type="button" class="btn btn-primary" id="review-dashboard-btn">Моё обучение</button>') +
          (meta ? '<button type="button" class="btn btn-secondary" id="review-open-lesson-btn">Открыть урок</button>' : '') +
          (nextDue.length ? '<button type="button" class="btn btn-ghost" id="review-dashboard-btn">Моё обучение</button>' : '') +
        '</div>' +
      '</div>';

    const nextBtn = stage.querySelector('#review-next-due-btn');
    if (nextBtn) nextBtn.addEventListener('click', function () { navigateTo('#review/' + encodeURIComponent(nextDue[0])); });
    const dashBtn = stage.querySelector('#review-dashboard-btn');
    if (dashBtn) dashBtn.addEventListener('click', function () { navigateTo('#dashboard'); });
    const lessonBtn = stage.querySelector('#review-open-lesson-btn');
    if (lessonBtn && meta) lessonBtn.addEventListener('click', function () { openLesson(meta.id, 'exact'); });
  }

  /* ========================================================================
     LEVEL DIAGNOSTIC (data/diagnostic.json, locked grading, no hints)
     ======================================================================== */

  async function startDiagnostic() {
    const mySeq = ++navigationSeq;
    enterTrainerScreen();
    syncHash('#diagnostic');
    resetSessionForMode('diagnostic');
    diagnosticRecorded = false;
    diagnosticResult = null;
    renderExamTheoryLock('Диагностика уровня', 'Теория скрыта, пока идёт тест.');

    const stage = document.getElementById('exercise-stage');
    if (stage) stage.innerHTML = '<div class="loading-state">Загружаем диагностический тест…</div>';

    let data = null;
    try {
      data = await loadExtrasJson('diagnosticFile', 'data/diagnostic.json');
    } catch (_) {
      data = null;
    }
    if (mySeq !== navigationSeq) return;
    const questions = data && Array.isArray(data.questions) ? data.questions.filter(function (q) { return q && q.type; }) : [];
    if (!questions.length) {
      renderExtrasMissing('Диагностика уровня');
      return;
    }

    sessionItems = questions.map(function (q) {
      const meta = getLessonMeta(q.lessonId);
      return makeSessionItem(meta, q, { level: q.level || (meta ? meta.level : '') });
    });
    sessionStatus = {};
    sessionItems.forEach(function (_, idx) { sessionStatus[idx] = 'pending'; });
    sessionIndex = 0;
    sessionMeta.showingSummary = false;

    updateTopbarLessonInfo();
    updateGlobalStatsUI();
    showToast('Диагностика: ' + sessionItems.length + ' вопросов, без подсказок', 'amber');
    renderCurrentSessionExercise();
  }

  function localScoreDiagnostic(results) {
    const byLevel = {};
    let score = 0;
    const wrongLessons = {};
    results.forEach(function (r) {
      const lvl = (r.question && r.question.level) || '—';
      if (!byLevel[lvl]) byLevel[lvl] = { correct: 0, total: 0 };
      byLevel[lvl].total += 1;
      if (r.isCorrect) {
        byLevel[lvl].correct += 1;
        score += 1;
      } else if (r.question && r.question.lessonId) {
        wrongLessons[r.question.lessonId] = true;
      }
    });
    const weakLessonIds = flatLessons.filter(function (l) { return wrongLessons[l.id]; }).map(function (l) { return l.id; });
    let recommended = weakLessonIds[0] || null;
    if (!recommended) {
      const firstOpen = flatLessons.find(function (l) { return !isLessonComplete(l.id); });
      recommended = firstOpen ? firstOpen.id : (flatLessons[0] && flatLessons[0].id);
    }
    function ratio(lvl) {
      const b = byLevel[lvl];
      return b && b.total ? b.correct / b.total : null;
    }
    const a2 = ratio('A2');
    const b1 = ratio('B1');
    const b2 = ratio('B2');
    let level = 'A1–A2';
    if (b2 !== null && b2 >= 0.7 && (b1 === null || b1 >= 0.7)) level = 'B2';
    else if (b1 !== null && b1 >= 0.6 && (a2 === null || a2 >= 0.6)) level = 'B1';
    else if (a2 !== null && a2 >= 0.6) level = 'A2';
    return { score: score, total: results.length, byLevel: byLevel, weakLessonIds: weakLessonIds, recommendedLessonId: recommended, level: level };
  }

  function renderDiagnosticSummary(stage) {
    const results = sessionItems.map(function (it, idx) {
      return { question: it.exercise, isCorrect: sessionStatus[idx] === 'solved' };
    });

    if (!diagnosticRecorded && results.length) {
      diagnosticRecorded = true;
      const local = localScoreDiagnostic(results);
      let scored = null;
      const fn = featureFn('scoreDiagnostic');
      if (fn) {
        try { scored = fn(results, curriculum, { progress: progress }); } catch (_) { scored = null; }
      }
      const rec = scored && typeof scored.recommendedLessonId === 'string' && getLessonMeta(scored.recommendedLessonId)
        ? scored.recommendedLessonId
        : local.recommendedLessonId;
      const weak = scored && Array.isArray(scored.weakLessonIds)
        ? scored.weakLessonIds.filter(function (lid) { return Boolean(getLessonMeta(lid)); })
        : local.weakLessonIds;
      diagnosticResult = Object.assign({}, local, { recommendedLessonId: rec, weakLessonIds: weak });
      progress.diagnostic = {
        takenAt: Date.now(),
        score: local.score,
        total: local.total,
        recommendedLessonId: rec,
        level: local.level
      };
      saveProgress();
    }

    const r = diagnosticResult || localScoreDiagnostic(results);
    const recMeta = r.recommendedLessonId ? getLessonMeta(r.recommendedLessonId) : null;
    const pctScore = r.total ? Math.round((r.score / r.total) * 100) : 0;
    const levelRows = ['A2', 'B1', 'B2'].concat(Object.keys(r.byLevel).filter(function (k) { return ['A2', 'B1', 'B2'].indexOf(k) === -1; }))
      .filter(function (lvl) { return r.byLevel[lvl]; })
      .map(function (lvl) {
        const b = r.byLevel[lvl];
        const p = b.total ? Math.round((b.correct / b.total) * 100) : 0;
        return '<div class="diag-level-row">' +
          '<span class="diag-level-name">' + escapeHtml(lvl) + '</span>' +
          '<span class="diag-level-bar"><span class="diag-level-fill" style="width:' + p + '%"></span></span>' +
          '<span class="diag-level-val">' + b.correct + '/' + b.total + '</span>' +
        '</div>';
      }).join('');
    const weakChips = (r.weakLessonIds || []).slice(0, 8).map(function (lid) {
      const m = getLessonMeta(lid);
      return m ? '<button type="button" class="weakest-topic-chip" data-open-lesson="' + escapeHtml(m.id) + '"><span>' + String(m.number).padStart(2, '0') + ' ' + escapeHtml(m.title) + '</span></button>' : '';
    }).join('');

    stage.innerHTML =
      '<div class="summary-card exam-summary">' +
        '<div class="summary-header">' +
          '<div class="summary-badge-icon">🎯</div>' +
          '<div>' +
            '<h2>Диагностика завершена</h2>' +
            '<p>Ориентировочный уровень: <strong>' + escapeHtml(r.level || '—') + '</strong></p>' +
          '</div>' +
        '</div>' +
        '<div class="summary-stats-grid">' +
          '<div class="stat-box"><div class="stat-value">' + r.score + '/' + r.total + '</div><div class="stat-label">Верно</div></div>' +
          '<div class="stat-box"><div class="stat-value" style="color:var(--amber)">' + pctScore + '%</div><div class="stat-label">Результат</div></div>' +
          '<div class="stat-box"><div class="stat-value" style="color:var(--blue)">' + escapeHtml(r.level || '—') + '</div><div class="stat-label">Уровень</div></div>' +
        '</div>' +
        (levelRows ? '<div class="diag-levels">' + levelRows + '</div>' : '') +
        (recMeta
          ? '<div class="diag-recommend">' +
              '<span class="diag-recommend-label">Рекомендуем начать с</span>' +
              '<strong>Урок ' + String(recMeta.number).padStart(2, '0') + ': ' + escapeHtml(recMeta.title) + '</strong>' +
            '</div>'
          : '') +
        (weakChips
          ? '<div class="exam-missed-section"><div class="exam-setup-label">Темы с ошибками</div><div class="weakest-chips-row">' + weakChips + '</div></div>'
          : '') +
        '<div class="summary-actions">' +
          (recMeta ? '<button type="button" class="btn btn-primary" id="diag-open-rec-btn">Начать урок ' + String(recMeta.number).padStart(2, '0') + ' →</button>' : '') +
          '<button type="button" class="btn btn-secondary" id="diag-dashboard-btn">Моё обучение</button>' +
          '<button type="button" class="btn btn-ghost" id="diag-retry-btn">Пройти заново</button>' +
        '</div>' +
      '</div>';

    const recBtn = stage.querySelector('#diag-open-rec-btn');
    if (recBtn && recMeta) recBtn.addEventListener('click', function () { openLesson(recMeta.id, true); });
    stage.querySelector('#diag-dashboard-btn').addEventListener('click', function () { navigateTo('#dashboard'); });
    stage.querySelector('#diag-retry-btn').addEventListener('click', function () { startDiagnostic(); });
    stage.querySelectorAll('[data-open-lesson]').forEach(function (btn) {
      btn.addEventListener('click', function () { openLesson(btn.getAttribute('data-open-lesson'), true); });
    });
  }

  /* ========================================================================
     RU → EN TRANSLATION MODE (data/translation-ru-en.json)
     ======================================================================== */

  function engineSupportsType(type) {
    const eng = global.ExerciseEngine;
    if (!eng) return false;
    if (typeof eng.supportsType === 'function') {
      try { return Boolean(eng.supportsType(type)); } catch (_) { /* fall through */ }
    }
    return typeof eng.getTypeLabel === 'function' && eng.getTypeLabel(type) !== 'Practice';
  }

  /** Use the engine's native `translate` widget; fall back to a `transform`-shaped exercise if unavailable. */
  function toTranslateExercise(raw) {
    const ex = Object.assign({}, raw, { type: 'translate' });
    if (engineSupportsType('translate')) return ex;
    return Object.assign({}, raw, {
      type: 'transform',
      sourceSentence: raw.sourceRu || '',
      targetInstruction: raw.instruction || 'Translate into English:'
    });
  }

  async function startTranslationMode(scope) {
    if (scope === 'all' || scope === 'lesson') translationScope = scope;
    const mySeq = ++navigationSeq;
    enterTrainerScreen();
    syncHash('#translate');
    resetSessionForMode('translate');
    renderExamTheoryLock('Перевод RU→EN', 'Переведите фразу на английский.');

    const stage = document.getElementById('exercise-stage');
    if (stage) stage.innerHTML = '<div class="loading-state">Загружаем фразы для перевода…</div>';

    let data = null;
    try {
      data = await loadExtrasJson('translationFile', 'data/translation-ru-en.json');
    } catch (_) {
      data = null;
    }
    if (mySeq !== navigationSeq) return;
    const all = data && Array.isArray(data.items) ? data.items.filter(function (it) { return it && it.sourceRu && Array.isArray(it.answers) && it.answers.length; }) : [];
    if (!all.length) {
      renderExtrasMissing('Перевод RU→EN');
      return;
    }

    let pool = all;
    if (translationScope === 'lesson' && currentLessonId) {
      pool = all.filter(function (it) { return it.lessonId === currentLessonId; });
      if (!pool.length) {
        showToast('Для текущего урока фраз пока нет — берём все темы.', 'amber');
        translationScope = 'all';
        pool = all;
      }
    }

    const picked = randomShuffle(pool).slice(0, TRANSLATION_COUNT);
    sessionItems = picked.map(function (raw) {
      return makeSessionItem(getLessonMeta(raw.lessonId), toTranslateExercise(raw));
    });
    sessionStatus = {};
    sessionItems.forEach(function (_, idx) { sessionStatus[idx] = 'pending'; });
    sessionIndex = 0;
    sessionMeta.showingSummary = false;

    updateTopbarLessonInfo();
    updateGlobalStatsUI();
    renderCurrentSessionExercise();
  }

  function renderTranslationSummary(stage, solved, total, accuracy) {
    stage.innerHTML =
      '<div class="summary-card">' +
        '<div class="summary-header">' +
          '<div class="summary-badge-icon">RU→EN</div>' +
          '<div>' +
            '<h2>Перевод завершён</h2>' +
            '<p>Русские ловушки побеждены в ' + solved + ' из ' + total + ' фраз.</p>' +
          '</div>' +
        '</div>' +
        '<div class="summary-stats-grid">' +
          '<div class="stat-box"><div class="stat-value">' + solved + '/' + total + '</div><div class="stat-label">Верно</div></div>' +
          '<div class="stat-box"><div class="stat-value" style="color:var(--amber)">' + accuracy + '%</div><div class="stat-label">Точность</div></div>' +
          '<div class="stat-box"><div class="stat-value" style="color:var(--blue)">' + (progress.bestStreak || 0) + '</div><div class="stat-label">Лучшая серия</div></div>' +
        '</div>' +
        '<div class="summary-actions">' +
          '<button type="button" class="btn btn-primary" id="tr-new-set-btn">Новый набор</button>' +
          (currentLessonId ? '<button type="button" class="btn btn-secondary" id="tr-back-lesson-btn">К уроку</button>' : '') +
          '<button type="button" class="btn btn-ghost" id="tr-dashboard-btn">Моё обучение</button>' +
        '</div>' +
      '</div>';
    stage.querySelector('#tr-new-set-btn').addEventListener('click', function () { startTranslationMode(translationScope); });
    const backBtn = stage.querySelector('#tr-back-lesson-btn');
    if (backBtn) backBtn.addEventListener('click', function () { openLesson(currentLessonId, 'exact'); });
    stage.querySelector('#tr-dashboard-btn').addEventListener('click', function () { navigateTo('#dashboard'); });
  }

  /* ========================================================================
     RESET ALL PROGRESS (invoked from the Stats / Backup modal danger zone)
     ======================================================================== */

  /**
   * Wipes learning progress but keeps UI preferences (theory language, layout, haptics).
   * Pass `true` (or { confirmed: true }) when the caller already asked the user to confirm.
   */
  function resetAllProgress(confirmed) {
    const skip = confirmed === true || (confirmed && confirmed.confirmed === true);
    if (!skip) {
      const ok = global.confirm('Сбросить весь прогресс: выполненные задания, серии, журнал активности, ошибки и повторы? Это действие нельзя отменить.');
      if (!ok) return false;
    }
    const keep = {
      theoryLang: progress.theoryLang,
      theoryOpen: progress.theoryOpen,
      theoryWidthPct: progress.theoryWidthPct,
      haptics: progress.haptics,
      autoRead: progress.autoRead,
      dailyGoal: progress.dailyGoal
    };
    progress = Object.assign(defaultProgress(), keep);
    saveProgress();
    syncHaptics();
    sessionItems = [];
    sessionStatus = {};
    if (global.AcademyFeatures && global.AcademyFeatures.isStatsModalOpen && global.AcademyFeatures.isStatsModalOpen()) {
      global.AcademyFeatures.closeStatsModal();
    }
    renderLessonDropdown();
    updateGlobalStatsUI();
    showToast('Весь прогресс сброшен.', 'amber');
    navigateTo('#dashboard', { force: true });
    return true;
  }

  /* ========================================================================
     EVENT WIRING & EXTENDED KEYBOARD SHORTCUTS
     ======================================================================== */

  function wireEvents() {
    // Brand home button -> Dashboard «Моё обучение»
    const brandBtn = document.getElementById('brand-home-btn');
    if (brandBtn) {
      brandBtn.addEventListener('click', function () {
        navigateTo('#dashboard');
      });
    }

    // Hash router
    global.addEventListener('hashchange', function () {
      handleRoute(parseRoute(global.location.hash));
    });

    // Delegated actions for non-trainer screens (views.js renders data-action / data-go)
    const screenView = document.getElementById('screen-view');
    if (screenView) {
      screenView.addEventListener('click', function (e) {
        const goEl = e.target.closest('[data-go]');
        if (goEl && screenView.contains(goEl)) {
          e.preventDefault();
          navigateTo(goEl.getAttribute('data-go'));
          return;
        }
        const actEl = e.target.closest('[data-action]');
        if (!actEl || !screenView.contains(actEl)) return;
        if (actEl.tagName === 'INPUT') return; // handled by change listener
        if (actEl.disabled) return;
        e.preventDefault();
        runViewAction(actEl.getAttribute('data-action'), actEl.getAttribute('data-arg'), actEl);
      });
      screenView.addEventListener('change', function (e) {
        const actEl = e.target.closest('input[data-action]');
        if (!actEl) return;
        runViewAction(actEl.getAttribute('data-action'), actEl.getAttribute('data-arg'), actEl);
      });
    }

    // Prev / Next lesson arrows
    const prevBtn = document.getElementById('prev-lesson-btn');
    const nextBtn = document.getElementById('next-lesson-btn');
    if (prevBtn) {
      prevBtn.addEventListener('click', function () {
        const meta = getLessonMeta(currentLessonId);
        if (meta && meta.flatIndex > 0) {
          openLesson(flatLessons[meta.flatIndex - 1].id, true);
        }
      });
    }
    if (nextBtn) {
      nextBtn.addEventListener('click', function () {
        const meta = getLessonMeta(currentLessonId);
        if (meta && meta.flatIndex < flatLessons.length - 1) {
          openLesson(flatLessons[meta.flatIndex + 1].id, true);
        }
      });
    }

    // Lesson dropdown toggle & selection
    const selectorBtn = document.getElementById('lesson-selector-btn');
    if (selectorBtn) {
      selectorBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        toggleLessonDropdown();
      });
    }

    const dropdownList = document.getElementById('lesson-dropdown-list');
    if (dropdownList) {
      dropdownList.addEventListener('click', function (e) {
        const item = e.target.closest('.dropdown-lesson-item');
        if (!item) return;
        const lessonId = item.getAttribute('data-lesson-id');
        if (lessonId) openLesson(lessonId, true);
      });
    }

    // NOTE: "Reset All Progress" now lives in the Stats / Backup modal danger zone
    // (see resetAllProgress() + initStatsModal({ onResetAll }) in init()).
    const allCoursesLink = document.getElementById('dropdown-all-courses-link');
    if (allCoursesLink) {
      allCoursesLink.addEventListener('click', function () {
        closeLessonDropdown();
      });
    }

    // Close dropdowns on outside click
    document.addEventListener('click', function (e) {
      const lessonWrap = document.getElementById('lesson-dropdown-wrap');
      if (lessonWrap && !lessonWrap.contains(e.target)) {
        closeLessonDropdown();
      }
      const tasksWrap = document.getElementById('tasks-dropdown-wrap');
      if (tasksWrap && !tasksWrap.contains(e.target)) {
        closeTasksDropdown();
      }
      const moreWrap = document.getElementById('action-more-wrap');
      if (moreWrap && !moreWrap.contains(e.target)) {
        closeActionMoreMenu();
      }
    });

    // Global Command Palette topbar button
    const cmdBtn = document.getElementById('cmd-search-btn');
    if (cmdBtn) {
      cmdBtn.addEventListener('click', function () {
        closeLessonDropdown();
        closeTasksDropdown();
        if (global.AcademyFeatures) global.AcademyFeatures.openCommandPalette();
      });
    }

    // Topbar Tasks dropdown toggle
    const tasksSelectorBtn = document.getElementById('tasks-selector-btn');
    if (tasksSelectorBtn) {
      tasksSelectorBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        toggleTasksDropdown();
      });
    }

    // Topbar right buttons
    const dictBtn = document.getElementById('dictation-btn');
    if (dictBtn) {
      dictBtn.addEventListener('click', function () {
        closeTasksDropdown();
        navigateTo('#dictation', { force: true });
      });
    }

    const examBtn = document.getElementById('mixed-exam-btn');
    if (examBtn) {
      examBtn.addEventListener('click', function () {
        closeTasksDropdown();
        navigateTo('#matrix', { force: true });
      });
    }

    const mistakesBtn = document.getElementById('mistakes-btn');
    if (mistakesBtn) {
      mistakesBtn.addEventListener('click', function () {
        closeTasksDropdown();
        navigateTo('#mistakes', { force: true });
      });
    }

    const verbsBtn = document.getElementById('irregular-verbs-btn');
    if (verbsBtn) {
      verbsBtn.addEventListener('click', function () {
        closeLessonDropdown();
        closeTasksDropdown();
        if (global.IrregularVerbs) global.IrregularVerbs.open();
      });
    }

    // Progress pill opens Stats, 12-Week Heatmap & JSON Backup Modal
    const progressPill = document.getElementById('overall-progress-pill');
    if (progressPill) {
      progressPill.addEventListener('click', function () {
        closeLessonDropdown();
        closeTasksDropdown();
        if (global.AcademyFeatures) global.AcademyFeatures.openStatsModal();
      });
    }

    // Theory panel toggle / close / mobile backdrop / delegated audio speaker clicks
    const railBtn = document.getElementById('theory-rail-btn');
    if (railBtn) railBtn.addEventListener('click', toggleTheoryPanel);

    const theoryCloseBtn = document.getElementById('theory-close-btn');
    if (theoryCloseBtn) {
      theoryCloseBtn.addEventListener('click', function () {
        setTheoryOpen(false, true);
      });
    }

    const backdrop = document.getElementById('theory-backdrop');
    if (backdrop) {
      backdrop.addEventListener('click', function () {
        setTheoryOpen(false, false);
      });
    }

    const theoryBody = document.getElementById('theory-body');
    if (theoryBody) {
      theoryBody.addEventListener('click', function (e) {
        const speakBtn = e.target.closest('.md-speak-btn');
        if (!speakBtn) return;
        const text = speakBtn.getAttribute('data-speak');
        if (text && global.SpeechManager) {
          const ok = global.SpeechManager.speak(text, speakBtn);
          if (!ok) showToast('Speech synthesis is unavailable in this browser.', 'amber');
        }
      });
    }

    // Mode exit button -> back to the lesson (exact saved task) or the relevant overview screen
    const modeExitBtn = document.getElementById('mode-exit-btn');
    if (modeExitBtn) {
      modeExitBtn.addEventListener('click', function () {
        exitCurrentMode();
      });
    }

    // Speed & Accent toggles in practice sub-bar
    const speedBtn = document.getElementById('speed-toggle-btn');
    if (speedBtn) {
      speedBtn.addEventListener('click', function () {
        if (global.SpeechManager && typeof global.SpeechManager.toggleRate === 'function') {
          global.SpeechManager.toggleRate();
          syncSpeechUi();
          showToast('Speech speed set to ' + global.SpeechManager.getRateLabel());
        }
      });
    }

    const accentBtn = document.getElementById('accent-toggle-btn');
    if (accentBtn) {
      accentBtn.addEventListener('click', function () {
        if (global.SpeechManager) {
          global.SpeechManager.toggleAccent();
          syncSpeechUi();
          showToast('Pronunciation accent set to ' + global.SpeechManager.getAccentLabel());
        }
      });
    }

    // Quick-jump pills & Tasks dropdown rows
    function jumpToTask(idx) {
      if (idx < 0 || idx >= sessionItems.length) return;
      sessionIndex = idx;
      renderCurrentSessionExercise();
    }

    const pillsWrap = document.getElementById('exercise-pills');
    if (pillsWrap) {
      pillsWrap.addEventListener('click', function (e) {
        const pill = e.target.closest('.ex-pill');
        if (!pill) return;
        jumpToTask(Number(pill.getAttribute('data-task-idx')));
      });
    }

    const tasksList = document.getElementById('tasks-list');
    if (tasksList) {
      tasksList.addEventListener('click', function (e) {
        const row = e.target.closest('.task-row');
        if (!row) return;
        closeTasksDropdown();
        jumpToTask(Number(row.getAttribute('data-task-idx')));
      });
    }

    // Theory EN / RU language switcher
    const theoryLangWrap = document.getElementById('theory-lang-switch');
    if (theoryLangWrap) {
      theoryLangWrap.addEventListener('click', function (e) {
        const btn = e.target.closest('.theory-lang-btn');
        if (!btn) return;
        const lang = btn.getAttribute('data-lang');
        if (lang) setTheoryLang(lang);
      });
    }

    // Bottom Action Bar buttons
    const btnCheck = document.getElementById('btn-check');
    const btnHint = document.getElementById('btn-hint');
    const btnShow = document.getElementById('btn-show-answer');
    const btnReset = document.getElementById('btn-reset');
    const btnNext = document.getElementById('btn-next');

    if (btnCheck) {
      btnCheck.addEventListener('click', function () {
        const isExamLocked = isGradeLocked();
        if (sessionMeta.checked || isExamLocked) {
          handleNextTask();
        } else {
          handleCheckAnswer();
        }
      });
    }
    if (btnHint) btnHint.addEventListener('click', handleShowHint);
    if (btnShow) btnShow.addEventListener('click', handleShowAnswer);
    if (btnReset) btnReset.addEventListener('click', handleResetExercise);
    if (btnNext) btnNext.addEventListener('click', handleNextTask);

    // Mobile "⋯" overflow menu (Show Answer / Reset / Skip)
    const btnMore = document.getElementById('btn-more');
    if (btnMore) {
      btnMore.addEventListener('click', function (e) {
        e.stopPropagation();
        toggleActionMoreMenu();
      });
    }
    [['more-show-answer', handleShowAnswer], ['more-reset', handleResetExercise], ['more-skip', handleNextTask]].forEach(function (pair) {
      const el = document.getElementById(pair[0]);
      if (el) {
        el.addEventListener('click', function () {
          closeActionMoreMenu();
          pair[1]();
        });
      }
    });

    // Keyboard shortcuts
    document.addEventListener('keydown', function (e) {
      // Ctrl+K / Cmd+K opens/toggles Global Command Palette
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        closeLessonDropdown();
        closeTasksDropdown();
        if (global.AcademyFeatures) {
          if (global.AcademyFeatures.isCommandPaletteOpen()) {
            global.AcademyFeatures.closeCommandPalette();
          } else {
            global.AcademyFeatures.closeStatsModal();
            if (global.IrregularVerbs && global.IrregularVerbs.isOpen()) global.IrregularVerbs.close();
            global.AcademyFeatures.openCommandPalette();
          }
        }
        return;
      }

      // Escape closes overlays in priority order
      if (e.key === 'Escape') {
        if (global.AcademyFeatures && global.AcademyFeatures.isCommandPaletteOpen()) {
          global.AcademyFeatures.closeCommandPalette();
          return;
        }
        if (global.AcademyFeatures && global.AcademyFeatures.isStatsModalOpen()) {
          global.AcademyFeatures.closeStatsModal();
          return;
        }
        if (global.IrregularVerbs && global.IrregularVerbs.isOpen()) {
          global.IrregularVerbs.close();
          return;
        }
        closeLessonDropdown();
        closeTasksDropdown();
        closeActionMoreMenu();
        if (isMobileViewport()) {
          setTheoryOpen(false, false);
        }
        return;
      }

      // BUG FIX 4: Ignore ALL main shortcuts whenever any modal or dropdown is open!
      if (isAnyOverlayOpen()) return;

      // Trainer shortcuts (Enter / H / T / L / Alt+arrows / 1-4) never fire on Dashboard / Catalog / Course screens
      if (currentScreen !== 'trainer') return;

      const activeTag = document.activeElement ? document.activeElement.tagName : '';
      const isTyping = activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT';

      // T toggles Theory panel anytime not typing
      if (!isTyping && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 't') {
        // In word-builder, let tile typing have priority if a tile starts with 't'
        const curItem = !sessionMeta.showingSummary && sessionItems[sessionIndex];
        const wEl = document.getElementById('active-widget-box');
        if (curItem && mode !== 'dictation' && curItem.exercise.type === 'word-builder' && wEl && !sessionMeta.revealed && !(isLockedGradingMode() && sessionMeta.checked)) {
          if (global.ExerciseEngine && typeof global.ExerciseEngine.handleWordBuilderTypePick === 'function' && global.ExerciseEngine.handleWordBuilderTypePick(wEl, curItem.exercise, e.key)) {
            e.preventDefault();
            if (sessionMeta.checked && sessionStatus[sessionIndex] !== 'solved' && !isLockedGradingMode()) {
              sessionMeta.checked = false;
              updateActionBarState();
            }
            return;
          }
        }
        e.preventDefault();
        toggleTheoryPanel();
        return;
      }

      if (sessionMeta.showingSummary || mode === 'exam-setup' || !sessionItems.length) return;

      // Alt+ArrowLeft / Alt+ArrowRight navigate previous/next task in session
      if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        e.preventDefault();
        if (e.key === 'ArrowLeft' && sessionIndex > 0) {
          sessionIndex -= 1;
          renderCurrentSessionExercise();
        } else if (e.key === 'ArrowRight' && sessionIndex < sessionItems.length - 1) {
          sessionIndex += 1;
          renderCurrentSessionExercise();
        }
        return;
      }

      const item = sessionItems[sessionIndex];
      const widgetEl = document.getElementById('active-widget-box');

      // Enter checks answer or advances to next task
      if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (activeTag === 'BUTTON' && !document.activeElement.classList.contains('mc-option-btn')) {
          return;
        }
        e.preventDefault();
        const isExamLocked = isGradeLocked();
        if (sessionMeta.checked || isExamLocked) {
          handleNextTask();
          return;
        }
        if (mode !== 'dictation' && widgetEl && activeTag === 'INPUT' && item && item.exercise.type === 'context-cloze') {
          const inputs = Array.from(widgetEl.querySelectorAll('input.cloze-input'));
          const curIdx = inputs.indexOf(document.activeElement);
          if (curIdx !== -1 && curIdx < inputs.length - 1) {
            inputs[curIdx + 1].focus();
            inputs[curIdx + 1].select();
            return;
          }
        }
        handleCheckAnswer();
        return;
      }

      const eng = global.ExerciseEngine;
      const exType = item && item.exercise ? item.exercise.type : '';
      const isNewKbType = Boolean(eng && typeof eng.isNewKeyboardType === 'function' && eng.isNewKeyboardType(exType));
      const widgetLocked = sessionMeta.revealed || (isLockedGradingMode() && sessionMeta.checked);
      function afterWidgetEdit() {
        if (sessionMeta.checked && sessionStatus[sessionIndex] !== 'solved' && !isLockedGradingMode()) {
          sessionMeta.checked = false;
          updateActionBarState();
        }
      }

      // Backspace undo for match-pairs / categorize
      if (!isTyping && !e.ctrlKey && !e.metaKey && !e.altKey && mode !== 'dictation' && e.key === 'Backspace' &&
          (exType === 'match-pairs' || exType === 'categorize') && eng && typeof eng.undoLast === 'function') {
        if (widgetLocked) return;
        if (widgetEl && eng.undoLast(widgetEl, item.exercise)) {
          e.preventDefault();
          afterWidgetEdit();
        }
        return;
      }

      // M toggles the microphone for speak exercises
      if (!isTyping && !e.ctrlKey && !e.metaKey && !e.altKey && mode !== 'dictation' && exType === 'speak' && e.key.toLowerCase() === 'm' &&
          eng && typeof eng.toggleMic === 'function') {
        if (widgetLocked) return;
        e.preventDefault();
        if (widgetEl) eng.toggleMic(widgetEl, item.exercise);
        return;
      }

      // Digits select options in multiple-choice and the new widget types (1-based)
      if (!isTyping && !e.ctrlKey && !e.metaKey && !e.altKey && mode !== 'dictation' && item && /^[1-9]$/.test(e.key) &&
          (exType === 'multiple-choice' || isNewKbType)) {
        if (widgetLocked) return;
        let handled = false;
        if (widgetEl && eng) {
          if (typeof eng.selectByNumber === 'function') handled = eng.selectByNumber(widgetEl, item.exercise, Number(e.key));
          else if (typeof eng.selectMcByNumber === 'function' && /^[1-4]$/.test(e.key)) handled = eng.selectMcByNumber(widgetEl, item.exercise, Number(e.key));
        }
        if (handled) {
          e.preventDefault();
          if (sessionMeta.checked && sessionStatus[sessionIndex] !== 'solved' && !isLockedGradingMode()) {
            sessionMeta.checked = false;
            updateActionBarState();
          }
        }
        return;
      }

      // Word-builder Backspace & letter typing
      if (!isTyping && !e.ctrlKey && !e.metaKey && !e.altKey && mode !== 'dictation' && item && item.exercise.type === 'word-builder') {
        if (e.key === 'Backspace') {
          if (sessionMeta.revealed || (isLockedGradingMode() && sessionMeta.checked)) return;
          if (widgetEl && global.ExerciseEngine.handleWordBuilderBackspace(widgetEl, item.exercise)) {
            e.preventDefault();
            if (sessionMeta.checked && sessionStatus[sessionIndex] !== 'solved' && !isLockedGradingMode()) {
              sessionMeta.checked = false;
              updateActionBarState();
            }
          }
          return;
        }

        if (e.key.length === 1 && /[a-zA-Z0-9']/.test(e.key)) {
          if (!sessionMeta.revealed && !(isLockedGradingMode() && sessionMeta.checked)) {
            if (widgetEl && typeof global.ExerciseEngine.handleWordBuilderTypePick === 'function') {
              if (global.ExerciseEngine.handleWordBuilderTypePick(widgetEl, item.exercise, e.key)) {
                e.preventDefault();
                if (sessionMeta.checked && sessionStatus[sessionIndex] !== 'solved' && !isLockedGradingMode()) {
                  sessionMeta.checked = false;
                  updateActionBarState();
                }
                return;
              }
            }
          }
        }
      }

      // H -> Show Hint (non-typing)
      if (!isTyping && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'h') {
        const hintBtn = document.getElementById('btn-hint');
        if (hintBtn && !hintBtn.disabled) {
          e.preventDefault();
          handleShowHint();
        }
        return;
      }

      // L -> Listen to audio (feedback listen btn, dictation play btn, or transform source btn)
      if (!isTyping && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'l') {
        const feedbackBtn = document.getElementById('feedback-listen-btn');
        if (feedbackBtn) {
          e.preventDefault();
          feedbackBtn.click();
          return;
        }
        const dictPlayBtn = document.getElementById('dictation-play-btn');
        if (dictPlayBtn) {
          e.preventDefault();
          dictPlayBtn.click();
          return;
        }
        const sourceAudioBtn = widgetEl && widgetEl.querySelector('.btn-audio');
        if (sourceAudioBtn) {
          e.preventDefault();
          sourceAudioBtn.click();
          return;
        }
      }
    });

    // BUG FIX 8: Synchronize mobile/desktop transition & restore Theory width cleanly
    let wasMobile = isMobileViewport();
    global.addEventListener('resize', function () {
      const nowMobile = isMobileViewport();
      const backdropEl = document.getElementById('theory-backdrop');
      const theoryPane = document.getElementById('theory-pane');
      if (!backdropEl || !theoryPane) return;

      if (wasMobile && !nowMobile) {
        // Mobile -> Desktop: restore persisted theory state & width
        const open = Boolean(progress.theoryOpen);
        setTheoryOpen(open, false);
        const pct = Math.min(64, Math.max(24, Number(progress.theoryWidthPct) || 42));
        theoryPane.style.width = pct + '%';
        backdropEl.hidden = true;
      } else if (!wasMobile && nowMobile) {
        // Desktop -> Mobile: close drawer cleanly
        setTheoryOpen(false, false);
        backdropEl.hidden = true;
      } else if (nowMobile) {
        backdropEl.hidden = theoryPane.classList.contains('collapsed');
      } else {
        backdropEl.hidden = true;
      }
      wasMobile = nowMobile;
    });
  }

  /* ========================================================================
     BOOTSTRAP
     ======================================================================== */

  async function init() {
    syncHaptics();
    syncSpeechUi();
    syncTheoryLangUi();
    applyLayoutPreferences();
    initSplitter();
    wireEvents();
    if (global.IrregularVerbs) global.IrregularVerbs.init();

    // Initialize Feature Modals (Stats/Heatmap/Backup & Command Palette)
    if (global.AcademyFeatures) {
      global.AcademyFeatures.initStatsModal({
        getProgress: function () { return progress; },
        getFlatLessons: function () { return flatLessons; },
        getTotals: getOverallTotals,
        setDailyGoal: function (val) {
          progress.dailyGoal = val;
          saveProgress();
          refreshAppScreen();
        },
        setHaptics: function (enabled) {
          progress.haptics = Boolean(enabled);
          saveProgress();
          syncHaptics();
          refreshAppScreen();
        },
        setAutoRead: function (enabled) {
          progress.autoRead = Boolean(enabled);
          saveProgress();
          showToast(progress.autoRead ? 'Auto-read enabled on correct answers.' : 'Auto-read disabled.');
        },
        openLesson: function (lid) { openLesson(lid, true); },
        drillWeakest: startWeakestDrill,
        showToast: showToast,
        onBackupImported: function (keys) {
          progress = loadProgress();
          pruneOrphanedMistakes();
          syncHaptics();
          syncSpeechUi();
          syncTheoryLangUi();
          applyLayoutPreferences();
          updateGlobalStatsUI();
          renderLessonDropdown();
          if (flatLessons.length) {
            if (currentScreen === 'trainer') {
              const target = (progress.lastLessonId && getLessonMeta(progress.lastLessonId))
                ? progress.lastLessonId
                : flatLessons[0].id;
              currentLessonId = target;
              openLesson(target, 'exact');
            } else {
              refreshAppScreen();
            }
          }
          showToast('Backup restored (' + (keys && keys.length ? keys.length : 0) + ' settings groups)!', '');
        }
      }, {
        // Engine shows the confirm() dialog and closes the modal before calling this
        onResetAll: function () { resetAllProgress(true); }
      });

      global.AcademyFeatures.initCommandPalette({
        getProgress: function () { return progress; },
        getFlatLessons: function () { return flatLessons; },
        loadRule: loadRule,
        getMistakeCounts: function () { return global.AcademyFeatures.getMistakeCounts(progress); },
        openLesson: function (lid) { openLesson(lid, true); },
        openLessonHeading: function (lid, headingId) {
          openLesson(lid, 'exact').then(function () {
            openTheoryToRule(lid, headingId);
          });
        },
        openExamSetup: function () { navigateTo('#matrix', { force: true }); },
        startDictation: function () { navigateTo('#dictation', { force: true }); },
        startMistakesReview: function () { navigateTo('#mistakes', { force: true }); },
        toggleTheory: toggleTheoryPanel,
        navigate: function (hash) { navigateTo(hash, { force: true }); }
      });
    }

    try {
      curriculum = await fetchJson('data/curriculum.json');
      flatLessons = [];
      let flatIdx = 0;

      (curriculum.modules || []).forEach(function (mod) {
        (mod.lessons || []).forEach(function (lesson) {
          flatLessons.push(Object.assign({}, lesson, {
            moduleId: mod.id,
            moduleTitle: mod.title,
            exerciseFile: mod.exerciseFile,
            flatIndex: flatIdx
          }));
          flatIdx += 1;
        });
      });

      if (!flatLessons.length) {
        throw new Error('Curriculum contains no lessons.');
      }

      if (progress.lastLessonId && getLessonMeta(progress.lastLessonId)) {
        currentLessonId = progress.lastLessonId;
      }

      // Initial route: URL hash > persisted lastRoute > Dashboard
      let target = '#dashboard';
      const fromUrl = parseRoute(global.location.hash);
      if (global.location.hash && (isKnownRoute(fromUrl) || fromUrl.query.start)) {
        target = global.location.hash;
      } else if (progress.lastRoute && isKnownRoute(parseRoute(progress.lastRoute))) {
        target = progress.lastRoute;
      }
      if (global.location.hash !== target) {
        try { global.history.replaceState(null, '', target); } catch (_) { /* ignore */ }
      }
      handleRoute(parseRoute(target));

      // Lazily preload all remaining exercise files so global counts, dropdown & pruning are 100% accurate
      loadAllExerciseFiles().then(function () {
        pruneOrphanedMistakes();
        backfillLessonReviews();
        updateGlobalStatsUI();
        renderLessonDropdown();
      });
    } catch (err) {
      enterTrainerScreen();
      renderLoadError(err);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);
