/**
 * js/app.js
 * Main controller for English Grammar Academy.
 * Manages curriculum loading, caching, localStorage progress persistence,
 * Lesson / Customizable Mixed Exam / SRS Mistakes Review / Dictation modes,
 * Theory deep-links, split-pane resizing, and extended keyboard shortcuts.
 */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'ega_progress_v1';
  const DICTATION_COUNT = 10;

  // In-memory state
  let curriculum = null;
  let flatLessons = []; // [{ ...lesson, moduleId, moduleTitle, exerciseFile, flatIndex }]
  const ruleCache = {}; // ruleFile -> markdown string
  const exerciseFileCache = {}; // exerciseFile -> { [lessonId]: Exercise[] }
  const lessonExercisesCache = {}; // lessonId -> Exercise[]

  let progress = loadProgress();

  // Navigation & async race guards
  let navigationSeq = 0;
  let theorySeq = 0;
  let currentTheoryLessonId = null;

  // Active session state
  let mode = 'lesson'; // 'lesson' | 'exam-setup' | 'exam' | 'mistakes' | 'dictation'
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
      autoRead: false
    };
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
        theoryLang: parsed.theoryLang === 'ru' ? 'ru' : 'en'
      });
      if (global.AcademyFeatures && typeof global.AcademyFeatures.normalizeAllMistakes === 'function') {
        global.AcademyFeatures.normalizeAllMistakes(merged);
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

  async function loadExerciseFile(exerciseFile) {
    if (exerciseFileCache[exerciseFile]) return exerciseFileCache[exerciseFile];
    const data = await fetchJson(exerciseFile);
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
    await loadExerciseFile(meta.exerciseFile);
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

    if (badgeEl) badgeEl.textContent = mode === 'dictation' ? 'Dictation' : 'Mixed Exam';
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

  async function openLesson(lessonId, startMode) {
    const meta = getLessonMeta(lessonId);
    if (!meta) return;

    const mySeq = ++navigationSeq;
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
      const exList = await loadLessonExercises(meta.id);
      if (mySeq !== navigationSeq) return;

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
      const savedIdx = hasPerLessonSaved
        ? progress.lastLessonTasks[meta.id]
        : (prevLessonId === meta.id && typeof progress.lastTaskIndex === 'number' ? progress.lastTaskIndex : null);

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
    if (stage) stage.innerHTML = '<div class="loading-state">Loading all 300 exercises for Exam Builder…</div>';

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
    const isStrictExam = mode === 'exam' && examConfig.strict;
    const isExamLocked = mode === 'exam' && (sessionMeta.checked || sessionStatus[sessionIndex] !== 'pending');

    let nextLabel = mode === 'dictation' ? 'Next Sentence' : 'Next Task';
    if (isLast && mode === 'exam') {
      nextLabel = 'View Exam Results';
    } else if (isLast && mode === 'mistakes') {
      nextLabel = 'Finish Review';
    } else if (isLast && mode === 'dictation') {
      nextLabel = 'Dictation Summary';
    } else if (isLast && mode === 'lesson') {
      nextLabel = 'Lesson Summary';
    }

    if (btnHint) {
      const hasHint = mode === 'dictation' ? true : Boolean(item && item.exercise.hint);
      btnHint.disabled = isStrictExam || !hasHint || sessionMeta.hintVisible || sessionMeta.checked || isExamLocked;
    }

    if (btnShow) {
      btnShow.disabled = isStrictExam || sessionMeta.checked || isExamLocked;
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

  function renderCurrentSessionExercise(options) {
    const opts = options || {};
    if (global.SpeechManager) global.SpeechManager.stop();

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
    const alreadyExamGraded = mode === 'exam' && Boolean(examRecords[sessionIndex]);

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
      saveProgress();
    }

    // Update Theory panel depending on mode
    if (mode === 'exam') {
      if (alreadyExamGraded && !examConfig.strict) {
        const meta = getLessonMeta(item.lessonId);
        if (meta) renderTheoryForLesson(meta);
      } else {
        renderExamTheoryLock();
      }
    } else if (mode === 'mistakes') {
      const meta = getLessonMeta(item.lessonId);
      if (meta) renderTheoryForLesson(meta);
    }

    stage.innerHTML = '';

    // Celebratory lesson banner OR Mistakes SRS radar bar
    ensureLessonCompleteBanner(stage);
    buildMistakesRadarBar(stage);

    const card = document.createElement('div');
    card.className = 'exercise-card';

    const showSourceMeta = mode === 'mistakes' || (alreadyExamGraded && !examConfig.strict);
    const kickerText = 'Task ' + (sessionIndex + 1) + ' of ' + sessionItems.length;
    const titleText = (mode === 'exam' && (!alreadyExamGraded || examConfig.strict))
      ? (global.ExerciseEngine.getTypeLabel(ex.type) + ' — Question ' + (sessionIndex + 1))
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
        // BUG FIX 2: Never unlock graded exam questions or revealed answers on edit!
        if (mode === 'exam') return;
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
      if (examConfig.strict) {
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
    if (mode !== 'exam' || examConfig.strict) return;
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

  function renderFeedbackBanner(kind, item, correctDisplay, diffHtml) {
    const slot = document.getElementById('feedback-slot');
    if (!slot) return;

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
        (ex.explanation
          ? '<p class="feedback-explanation">' + escapeHtml(ex.explanation) + '</p>'
          : '') +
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

    // Lock already-graded exam questions & revealed tasks
    if (mode === 'exam' && (sessionMeta.checked || sessionStatus[sessionIndex] !== 'pending')) return;
    if (sessionMeta.revealed) return;

    const item = sessionItems[sessionIndex];
    const ex = item.exercise;
    const widgetEl = document.getElementById('active-widget-box');
    if (!widgetEl) return;

    const result = global.ExerciseEngine.checkAnswer(ex, widgetEl);
    if (result.empty) {
      showToast('Enter or select an answer first.', 'amber');
      return;
    }

    // FEATURE 2: Typo Nudge on first check (non-strict exam)
    const isStrictExam = mode === 'exam' && examConfig.strict;
    if (!result.isCorrect && result.nearTypo && !sessionMeta.typoNudged && !isStrictExam) {
      sessionMeta.typoNudged = true;
      renderTypoNudgeBanner();
      const firstInput = widgetEl.querySelector('input');
      if (firstInput) firstInput.focus();
      return;
    }

    sessionMeta.checked = true;

    if (result.isCorrect) {
      sessionStatus[sessionIndex] = 'solved';
      progress.streak = (progress.streak || 0) + 1;
      if (progress.streak > (progress.bestStreak || 0)) {
        progress.bestStreak = progress.streak;
      }

      if (global.AcademyFeatures) {
        global.AcademyFeatures.recordDailyPractice(progress, 1);
      }

      progress.completed[ex.id] = {
        lessonId: item.lessonId,
        solvedAt: Date.now()
      };

      // SRS advancement: clean first-try solve in Mistakes Review OR Lesson mode
      if ((mode === 'mistakes' || mode === 'lesson') && !sessionMeta.revealed && !sessionMeta.hadWrongAttempt && progress.mistakes[ex.id]) {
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

      if (mode === 'exam') {
        examRecords[sessionIndex] = {
          status: 'solved',
          userDisplay: result.userDisplay || '',
          correctDisplay: result.correctDisplay || '',
          diffHtml: ''
        };
      }

      saveProgress();

      if (isStrictExam) {
        renderStrictRecordedBanner();
      } else {
        revealExamTopicIfApplicable(item);
        renderFeedbackBanner('correct', item, result.correctDisplay, '');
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

      if (global.AcademyFeatures) {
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

      if (mode === 'exam') {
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
    if (mode === 'exam' && examConfig.strict) return;
    if (mode === 'dictation') {
      handleDictationHint();
      return;
    }
    const item = sessionItems[sessionIndex];
    const hint = item.exercise.hint;
    const hintSlot = document.getElementById('hint-slot');
    if (!hint || !hintSlot) return;

    sessionMeta.hintVisible = true;
    hintSlot.hidden = false;
    hintSlot.innerHTML =
      '<div class="hint-box">' +
        '<span class="hint-box-label">Hint:</span>' +
        '<span>' + escapeHtml(hint) + '</span>' +
      '</div>';
    updateActionBarState();
  }

  function handleShowAnswer() {
    if (sessionMeta.showingSummary || mode === 'exam-setup' || !sessionItems.length) return;
    if (mode === 'exam' && (examConfig.strict || sessionMeta.checked || sessionStatus[sessionIndex] !== 'pending')) return;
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
      sessionStatus[sessionIndex] = mode === 'exam' ? 'wrong' : 'revealed';
      if (!progress.mistakes[ex.id]) {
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

    if (mode === 'exam') {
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
    if (mode === 'exam' && (sessionMeta.checked || sessionStatus[sessionIndex] !== 'pending')) return;

    // BUG FIX 2: Keep hadWrongAttempt in Mistakes Review so Reset cannot cheat SRS mastery!
    const preserveWrong = mode === 'mistakes' && sessionMeta.hadWrongAttempt;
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
     EVENT WIRING & EXTENDED KEYBOARD SHORTCUTS
     ======================================================================== */

  function wireEvents() {
    // Brand home button -> back to current lesson preserving exact saved task
    const brandBtn = document.getElementById('brand-home-btn');
    if (brandBtn) {
      brandBtn.addEventListener('click', function () {
        if (flatLessons.length) {
          openLesson(currentLessonId || flatLessons[0].id, 'exact');
        }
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

    // Reset all progress button
    const resetAllBtn = document.getElementById('reset-all-progress-btn');
    if (resetAllBtn) {
      resetAllBtn.addEventListener('click', function () {
        const ok = global.confirm('Reset all completed tasks, streak, activity log, and mistakes history? This cannot be undone.');
        if (!ok) return;
        progress = defaultProgress();
        saveProgress();
        closeLessonDropdown();
        showToast('All progress has been reset.', 'amber');
        if (flatLessons.length) {
          openLesson(currentLessonId || flatLessons[0].id, false);
        }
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
        startDictationMode('all');
      });
    }

    const examBtn = document.getElementById('mixed-exam-btn');
    if (examBtn) {
      examBtn.addEventListener('click', function () {
        closeTasksDropdown();
        openExamSetup();
      });
    }

    const mistakesBtn = document.getElementById('mistakes-btn');
    if (mistakesBtn) {
      mistakesBtn.addEventListener('click', function () {
        closeTasksDropdown();
        startMistakesReview();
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

    // Mode exit button -> preserve exact saved task index
    const modeExitBtn = document.getElementById('mode-exit-btn');
    if (modeExitBtn) {
      modeExitBtn.addEventListener('click', function () {
        if (flatLessons.length) {
          openLesson(currentLessonId || flatLessons[0].id, 'exact');
        }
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
        const isExamLocked = mode === 'exam' && (sessionMeta.checked || sessionStatus[sessionIndex] !== 'pending');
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
        if (isMobileViewport()) {
          setTheoryOpen(false, false);
        }
        return;
      }

      // BUG FIX 4: Ignore ALL main shortcuts whenever any modal or dropdown is open!
      if (isAnyOverlayOpen()) return;

      const activeTag = document.activeElement ? document.activeElement.tagName : '';
      const isTyping = activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT';

      // T toggles Theory panel anytime not typing
      if (!isTyping && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 't') {
        // In word-builder, let tile typing have priority if a tile starts with 't'
        const curItem = !sessionMeta.showingSummary && sessionItems[sessionIndex];
        const wEl = document.getElementById('active-widget-box');
        if (curItem && mode !== 'dictation' && curItem.exercise.type === 'word-builder' && wEl && !sessionMeta.revealed && !(mode === 'exam' && sessionMeta.checked)) {
          if (global.ExerciseEngine && typeof global.ExerciseEngine.handleWordBuilderTypePick === 'function' && global.ExerciseEngine.handleWordBuilderTypePick(wEl, curItem.exercise, e.key)) {
            e.preventDefault();
            if (sessionMeta.checked && sessionStatus[sessionIndex] !== 'solved' && mode !== 'exam') {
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
        const isExamLocked = mode === 'exam' && (sessionMeta.checked || sessionStatus[sessionIndex] !== 'pending');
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

      // 1-4 selects option in multiple-choice when not typing
      if (!isTyping && !e.ctrlKey && !e.metaKey && !e.altKey && mode !== 'dictation' && item && item.exercise.type === 'multiple-choice' && /^[1-4]$/.test(e.key)) {
        if (sessionMeta.revealed || (mode === 'exam' && sessionMeta.checked)) return;
        if (widgetEl && global.ExerciseEngine.selectMcByNumber(widgetEl, item.exercise, Number(e.key))) {
          e.preventDefault();
          if (sessionMeta.checked && sessionStatus[sessionIndex] !== 'solved' && mode !== 'exam') {
            sessionMeta.checked = false;
            updateActionBarState();
          }
        }
        return;
      }

      // Word-builder Backspace & letter typing
      if (!isTyping && !e.ctrlKey && !e.metaKey && !e.altKey && mode !== 'dictation' && item && item.exercise.type === 'word-builder') {
        if (e.key === 'Backspace') {
          if (sessionMeta.revealed || (mode === 'exam' && sessionMeta.checked)) return;
          if (widgetEl && global.ExerciseEngine.handleWordBuilderBackspace(widgetEl, item.exercise)) {
            e.preventDefault();
            if (sessionMeta.checked && sessionStatus[sessionIndex] !== 'solved' && mode !== 'exam') {
              sessionMeta.checked = false;
              updateActionBarState();
            }
          }
          return;
        }

        if (e.key.length === 1 && /[a-zA-Z0-9']/.test(e.key)) {
          if (!sessionMeta.revealed && !(mode === 'exam' && sessionMeta.checked)) {
            if (widgetEl && typeof global.ExerciseEngine.handleWordBuilderTypePick === 'function') {
              if (global.ExerciseEngine.handleWordBuilderTypePick(widgetEl, item.exercise, e.key)) {
                e.preventDefault();
                if (sessionMeta.checked && sessionStatus[sessionIndex] !== 'solved' && mode !== 'exam') {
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
          syncSpeechUi();
          syncTheoryLangUi();
          applyLayoutPreferences();
          updateGlobalStatsUI();
          renderLessonDropdown();
          if (flatLessons.length) {
            const target = (progress.lastLessonId && getLessonMeta(progress.lastLessonId))
              ? progress.lastLessonId
              : flatLessons[0].id;
            openLesson(target, 'exact');
          }
          showToast('Backup restored (' + keys.length + ' settings groups)!', '');
        }
      });

      global.AcademyFeatures.initCommandPalette({
        getFlatLessons: function () { return flatLessons; },
        loadRule: loadRule,
        getMistakeCounts: function () { return global.AcademyFeatures.getMistakeCounts(progress); },
        openLesson: function (lid) { openLesson(lid, true); },
        openLessonHeading: function (lid, headingId) {
          openLesson(lid, 'exact').then(function () {
            openTheoryToRule(lid, headingId);
          });
        },
        openExamSetup: openExamSetup,
        startDictation: function () { startDictationMode('all'); },
        startMistakesReview: function () { startMistakesReview(); },
        toggleTheory: toggleTheoryPanel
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

      const initialLesson = (progress.lastLessonId && getLessonMeta(progress.lastLessonId))
        ? progress.lastLessonId
        : flatLessons[0].id;

      await openLesson(initialLesson, 'exact');

      // Lazily preload all remaining exercise files so global counts, dropdown & pruning are 100% accurate
      loadAllExerciseFiles().then(function () {
        pruneOrphanedMistakes();
        updateGlobalStatsUI();
        renderLessonDropdown();
      });
    } catch (err) {
      renderLoadError(err);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);
