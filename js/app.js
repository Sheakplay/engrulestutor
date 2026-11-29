/**
 * js/app.js
 * Main controller for English Grammar Academy.
 * Manages curriculum loading, caching, localStorage progress persistence,
 * Lesson / Mixed Exam / Mistakes Review modes, split-pane resizing, and keyboard shortcuts.
 */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'ega_progress_v1';
  const EXAM_QUESTION_COUNT = 15;

  // In-memory state
  let curriculum = null;
  let flatLessons = []; // [{ ...lesson, moduleId, moduleTitle, exerciseFile, flatIndex }]
  const ruleCache = {}; // ruleFile -> markdown string
  const exerciseFileCache = {}; // exerciseFile -> { [lessonId]: Exercise[] }
  const lessonExercisesCache = {}; // lessonId -> Exercise[]

  let progress = loadProgress();

  // Active session state
  let mode = 'lesson'; // 'lesson' | 'exam' | 'mistakes'
  let currentLessonId = null;
  let sessionItems = []; // [{ exercise, lessonId, lessonTitle, level, ruleFile }]
  let sessionIndex = 0;
  let sessionStatus = {}; // key: sessionIndex -> 'pending' | 'solved' | 'wrong' | 'revealed'
  let sessionMeta = {
    hintVisible: false,
    checked: false,
    revealed: false,
    hadWrongAttempt: false,
    showingSummary: false
  };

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
      theoryWidthPct: 42
    };
  }

  function loadProgress() {
    try {
      const raw = global.localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultProgress();
      const parsed = JSON.parse(raw);
      return Object.assign(defaultProgress(), parsed, {
        completed: parsed.completed && typeof parsed.completed === 'object' ? parsed.completed : {},
        mistakes: parsed.mistakes && typeof parsed.mistakes === 'object' ? parsed.mistakes : {},
        lastLessonTasks: parsed.lastLessonTasks && typeof parsed.lastLessonTasks === 'object' ? parsed.lastLessonTasks : {}
      });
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
    return global.MarkdownParser ? global.MarkdownParser.escapeHtml(str) : String(str);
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

  async function loadRule(ruleFile) {
    if (ruleCache[ruleFile]) return ruleCache[ruleFile];
    const md = await fetchText(ruleFile);
    ruleCache[ruleFile] = md;
    return md;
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

  /* ========================================================================
     UI HELPERS: TOPBAR, DROPDOWN, THEORY PANEL, SPLITTER, TASKS DRAWER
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
      const pct = Math.min(65, Math.max(24, Number(progress.theoryWidthPct) || 42));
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
      const railWidth = 36;
      const available = rect.width - railWidth;
      if (available <= 0) return;
      const rawPct = ((clientX - rect.left - railWidth) / available) * 100;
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

  function syncAccentUi() {
    const label = global.SpeechManager ? global.SpeechManager.getAccentLabel() : 'US';
    const el1 = document.getElementById('accent-toggle-label');
    const el2 = document.getElementById('verbs-accent-label');
    if (el1) el1.textContent = label;
    if (el2) el2.textContent = label;
  }

  function updateGlobalStatsUI() {
    // Overall completed vs total loaded exercises
    let totalTasks = 0;
    let totalCompleted = 0;

    flatLessons.forEach(function (lesson) {
      const exList = lessonExercisesCache[lesson.id];
      if (Array.isArray(exList) && exList.length) {
        totalTasks += exList.length;
        exList.forEach(function (ex) {
          if (progress.completed[ex.id]) totalCompleted += 1;
        });
      }
    });

    const overallEl = document.getElementById('overall-progress-text');
    if (overallEl) {
      overallEl.textContent = totalCompleted + ' / ' + (totalTasks || '…');
    }

    const dropdownStats = document.getElementById('dropdown-total-stats');
    if (dropdownStats) {
      dropdownStats.textContent = totalCompleted + ' / ' + totalTasks + ' tasks';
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

    // Mistakes badge
    const mistakeIds = Object.keys(progress.mistakes);
    const mistakeBadge = document.getElementById('mistakes-count-badge');
    if (mistakeBadge) {
      if (mistakeIds.length > 0) {
        mistakeBadge.hidden = false;
        mistakeBadge.textContent = String(mistakeIds.length);
      } else {
        mistakeBadge.hidden = true;
      }
    }

    // Mode button active states
    const examBtn = document.getElementById('mixed-exam-btn');
    const mistakesBtn = document.getElementById('mistakes-btn');
    if (examBtn) examBtn.classList.toggle('active-mode', mode === 'exam');
    if (mistakesBtn) mistakesBtn.classList.toggle('active-mode', mode === 'mistakes');
  }

  function updateTopbarLessonInfo() {
    const numEl = document.getElementById('topbar-lesson-num');
    const titleEl = document.getElementById('topbar-lesson-title');
    const stepEl = document.getElementById('step-pill');
    const prevBtn = document.getElementById('prev-lesson-btn');
    const nextBtn = document.getElementById('next-lesson-btn');

    if (mode === 'exam') {
      if (numEl) numEl.textContent = 'EX';
      if (titleEl) titleEl.textContent = 'Mixed Exam (All Topics)';
      if (stepEl) stepEl.textContent = sessionItems.length + ' Qs';
      if (prevBtn) prevBtn.disabled = true;
      if (nextBtn) nextBtn.disabled = true;
      return;
    }

    if (mode === 'mistakes') {
      if (numEl) numEl.textContent = '!!';
      if (titleEl) titleEl.textContent = 'Mistakes Review';
      if (stepEl) stepEl.textContent = sessionItems.length + ' left';
      if (prevBtn) prevBtn.disabled = true;
      if (nextBtn) nextBtn.disabled = true;
      return;
    }

    const meta = getLessonMeta(currentLessonId);
    if (!meta) return;

    if (numEl) numEl.textContent = String(meta.number).padStart(2, '0');
    if (titleEl) titleEl.textContent = meta.title;
    if (stepEl) stepEl.textContent = meta.number + ' / ' + flatLessons.length;
    if (prevBtn) prevBtn.disabled = meta.flatIndex <= 0;
    if (nextBtn) nextBtn.disabled = meta.flatIndex >= flatLessons.length - 1;
  }

  function renderLessonDropdown() {
    const listEl = document.getElementById('lesson-dropdown-list');
    if (!listEl || !curriculum) return;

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
        const progressLabel = total > 0
          ? (isFinished ? '✓ ' + done + '/' + total : done + '/' + total)
          : '—';

        return (
          '<button type="button" class="dropdown-lesson-item' + (isActive ? ' active' : '') + '" data-lesson-id="' + escapeHtml(lesson.id) + '" role="menuitem">' +
            '<span class="dd-num">' + String(lesson.number).padStart(2, '0') + '</span>' +
            '<span class="dd-info"><span class="dd-title">' + escapeHtml(lesson.title) + '</span></span>' +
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
     THEORY PANE RENDERING
     ======================================================================== */

  async function renderTheoryForLesson(lessonMeta) {
    const badgeEl = document.getElementById('theory-lesson-badge');
    const levelEl = document.getElementById('theory-level-pill');
    const titleEl = document.getElementById('theory-title');
    const bodyEl = document.getElementById('theory-body');
    if (!bodyEl || !lessonMeta) return;

    if (badgeEl) badgeEl.textContent = 'Lesson ' + String(lessonMeta.number).padStart(2, '0');
    if (levelEl) {
      levelEl.textContent = lessonMeta.level || '';
      levelEl.hidden = !lessonMeta.level;
    }
    if (titleEl) titleEl.textContent = lessonMeta.title;

    bodyEl.innerHTML = '<div class="loading-state">Loading grammar rules…</div>';

    try {
      const md = await loadRule(lessonMeta.ruleFile);
      bodyEl.innerHTML = global.MarkdownParser.render(md);
      bodyEl.scrollTop = 0;
    } catch (err) {
      bodyEl.innerHTML =
        '<div class="summary-card error-card">' +
          '<h2>Could not load lesson theory</h2>' +
          '<p>' + escapeHtml(err.message) + '</p>' +
          '<p style="font-size:12.5px; color:var(--text-muted);">Make sure you serve this site via GitHub Pages or a local server (e.g. <code>python3 -m http.server 8000</code>).</p>' +
        '</div>';
    }
  }

  function renderExamTheoryLock(item) {
    const badgeEl = document.getElementById('theory-lesson-badge');
    const levelEl = document.getElementById('theory-level-pill');
    const titleEl = document.getElementById('theory-title');
    const bodyEl = document.getElementById('theory-body');
    if (!bodyEl) return;

    if (badgeEl) badgeEl.textContent = 'Mixed Exam';
    if (levelEl) levelEl.hidden = true;
    if (titleEl) titleEl.textContent = 'Theory Hidden';

    bodyEl.innerHTML =
      '<div class="exam-theory-lock">' +
        '<div class="exam-theory-lock-icon">' +
          '<svg viewBox="0 0 16 16" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
            '<rect x="3.5" y="7" width="9" height="7" rx="1.5"/>' +
            '<path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/>' +
          '</svg>' +
        '</div>' +
        '<h3>No Spoilers During Exam</h3>' +
        '<p>The grammar topic and theory sheet are hidden while you answer this question. Check your answer to reveal which lesson it belongs to!</p>' +
      '</div>';
  }

  /* ========================================================================
     SESSION MANAGEMENT: LESSON / MIXED EXAM / MISTAKES REVIEW
     ======================================================================== */

  async function openLesson(lessonId, startMode) {
    const meta = getLessonMeta(lessonId);
    if (!meta) return;

    mode = 'lesson';
    currentLessonId = meta.id;
    progress.lastLessonId = meta.id;
    saveProgress();

    closeLessonDropdown();
    closeTasksDropdown();
    updateTopbarLessonInfo();
    updateGlobalStatsUI();

    // Load theory and exercises in parallel
    renderTheoryForLesson(meta);

    const stage = document.getElementById('exercise-stage');
    if (stage) stage.innerHTML = '<div class="loading-state">Loading lesson exercises…</div>';

    try {
      const exList = await loadLessonExercises(meta.id);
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
      const savedIdx = progress.lastLessonTasks && typeof progress.lastLessonTasks[meta.id] === 'number'
        ? progress.lastLessonTasks[meta.id]
        : (progress.lastLessonId === meta.id && typeof progress.lastTaskIndex === 'number' ? progress.lastTaskIndex : null);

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
      renderLoadError(err);
    }
  }

  async function startMixedExam() {
    closeLessonDropdown();
    if (global.SpeechManager) global.SpeechManager.stop();

    const stage = document.getElementById('exercise-stage');
    if (stage) stage.innerHTML = '<div class="loading-state">Preparing 15-question Mixed Exam across all modules…</div>';

    await loadAllExerciseFiles();

    // Gather pool grouped by lesson so exam covers diverse topics
    const pools = [];
    flatLessons.forEach(function (lesson) {
      const list = lessonExercisesCache[lesson.id];
      if (Array.isArray(list) && list.length) {
        const shuffled = list.slice().sort(function () { return Math.random() - 0.5; });
        pools.push({ lesson: lesson, items: shuffled });
      }
    });

    if (!pools.length) {
      showToast('No exercises could be loaded yet.', 'red');
      return;
    }

    // Shuffle lesson order and pick round-robin up to 15
    pools.sort(function () { return Math.random() - 0.5; });
    const picked = [];
    let round = 0;
    while (picked.length < EXAM_QUESTION_COUNT) {
      let addedThisRound = false;
      for (let p = 0; p < pools.length && picked.length < EXAM_QUESTION_COUNT; p += 1) {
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

    // Final shuffle of picked questions
    picked.sort(function () { return Math.random() - 0.5; });

    mode = 'exam';
    sessionItems = picked;
    sessionIndex = 0;
    sessionStatus = {};
    picked.forEach(function (_, idx) { sessionStatus[idx] = 'pending'; });
    sessionMeta.showingSummary = false;

    updateTopbarLessonInfo();
    updateGlobalStatsUI();
    showToast('Mixed Exam started — ' + picked.length + ' random questions!', 'amber');
    renderCurrentSessionExercise();
  }

  async function startMistakesReview() {
    closeLessonDropdown();
    if (global.SpeechManager) global.SpeechManager.stop();

    const mistakeIds = Object.keys(progress.mistakes);
    if (!mistakeIds.length) {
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
    if (stage) stage.innerHTML = '<div class="loading-state">Loading your mistakes queue…</div>';

    // Load only needed module exercise files
    const neededFiles = new Set();
    mistakeIds.forEach(function (exId) {
      const rec = progress.mistakes[exId];
      const meta = rec ? getLessonMeta(rec.lessonId) : null;
      if (meta && meta.exerciseFile) neededFiles.add(meta.exerciseFile);
    });
    if (neededFiles.size) {
      await Promise.allSettled(Array.from(neededFiles).map(loadExerciseFile));
    } else {
      await loadAllExerciseFiles();
    }

    const items = [];
    mistakeIds.forEach(function (exId) {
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

    mode = 'mistakes';
    sessionItems = items;
    sessionIndex = 0;
    sessionStatus = {};
    items.forEach(function (_, idx) { sessionStatus[idx] = 'wrong'; });
    sessionMeta.showingSummary = false;

    updateTopbarLessonInfo();
    updateGlobalStatsUI();
    if (!items.length) {
      renderEmptyMistakesState();
      return;
    }

    renderCurrentSessionExercise();
  }

  /* ========================================================================
     PRACTICE STAGE & TASKS DRAWER RENDERING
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
      if (mode === 'exam') {
        modeBanner.hidden = false;
        modeBannerLabel.textContent = 'Mixed Exam (' + sessionItems.length + ' Qs)';
      } else if (mode === 'mistakes') {
        modeBanner.hidden = false;
        modeBannerLabel.textContent = 'Mistakes Review';
      } else {
        modeBanner.hidden = true;
      }
    }

    const total = sessionItems.length;
    let solvedCount = 0;
    for (let i = 0; i < total; i += 1) {
      if (sessionStatus[i] === 'solved') solvedCount += 1;
    }

    // Exercise pills
    if (pillsWrap) {
      pillsWrap.innerHTML = sessionItems.map(function (_, idx) {
        const st = sessionStatus[idx] || 'pending';
        const classes = ['ex-pill'];
        if (!sessionMeta.showingSummary && idx === sessionIndex) classes.push('active');
        if (st === 'solved') classes.push('solved');
        else if (st === 'wrong') classes.push('failed');
        return '<button type="button" class="' + classes.join(' ') + '" data-task-idx="' + idx + '" role="tab" aria-selected="' + (idx === sessionIndex) + '">' + (idx + 1) + '</button>';
      }).join('');
    }

    // Active exercise type badge
    const currentItem = sessionItems[sessionIndex];
    if (typeBadge) {
      typeBadge.textContent = currentItem
        ? global.ExerciseEngine.getTypeLabel(currentItem.exercise.type).toUpperCase()
        : 'READY';
    }

    // Topbar Tasks dropdown pill & header ("Tasks (completed X of Y)")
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

    // Tasks Drawer rows
    if (tasksList) {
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
        }

        // In exam mode hide revealing task titles that include lesson names until answered
        const displayTitle = (mode === 'exam' && st === 'pending')
          ? 'Exam Question #' + (idx + 1)
          : (it.exercise.taskTitle || ('Task ' + (idx + 1)));

        const typeShort = global.ExerciseEngine.getTypeLabel(it.exercise.type);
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

  function updateActionBarState() {
    const actionBar = document.getElementById('action-bar');
    const btnCheck = document.getElementById('btn-check');
    const btnHint = document.getElementById('btn-hint');
    const btnShow = document.getElementById('btn-show-answer');
    const btnReset = document.getElementById('btn-reset');
    const btnNext = document.getElementById('btn-next');
    const shortcutHint = document.getElementById('shortcut-hint');

    if (!actionBar) return;

    if (sessionMeta.showingSummary || !sessionItems.length) {
      actionBar.hidden = true;
      return;
    }

    actionBar.hidden = false;
    const isLast = sessionIndex >= sessionItems.length - 1;
    const item = sessionItems[sessionIndex];

    let nextLabel = 'Next Task';
    if (isLast && mode === 'exam') {
      nextLabel = 'View Exam Results';
    } else if (isLast && mode === 'mistakes') {
      nextLabel = 'Finish Review';
    } else if (isLast && mode === 'lesson') {
      nextLabel = 'Lesson Summary';
    }

    if (btnHint) {
      btnHint.disabled = !item || !item.exercise.hint || sessionMeta.hintVisible || sessionMeta.checked;
    }

    if (btnShow) {
      btnShow.disabled = sessionMeta.checked;
    }

    if (btnCheck) {
      btnCheck.disabled = false;
      if (sessionMeta.checked) {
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
      btnNext.hidden = sessionMeta.checked;
      const nextSpan = btnNext.querySelector('span');
      if (nextSpan) {
        nextSpan.textContent = isLast ? nextLabel : 'Skip';
      }
    }

    if (shortcutHint) {
      shortcutHint.textContent = sessionMeta.checked
        ? 'Enter for next task'
        : 'Enter to check';
    }

    if (btnReset) btnReset.disabled = false;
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
      examBtn.addEventListener('click', startMixedExam);
    }
  }

  function renderCurrentSessionExercise() {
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

    const item = sessionItems[sessionIndex];
    const ex = item.exercise;

    sessionMeta.hintVisible = false;
    sessionMeta.checked = false;
    sessionMeta.revealed = false;
    sessionMeta.hadWrongAttempt = false;
    sessionMeta.showingSummary = false;

    // Persist exact open task so page reload returns to this exact exercise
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
      renderExamTheoryLock(item);
    } else if (mode === 'mistakes') {
      const meta = getLessonMeta(item.lessonId);
      if (meta) renderTheoryForLesson(meta);
    }

    stage.innerHTML = '';

    // Show celebratory lesson complete banner if every task in this lesson is solved
    ensureLessonCompleteBanner(stage);

    // Build main exercise card
    const card = document.createElement('div');
    card.className = 'exercise-card';

    const showSourceMeta = mode === 'mistakes';
    const kickerText = 'Task ' + (sessionIndex + 1) + ' of ' + sessionItems.length;
    const titleText = (mode === 'exam')
      ? (global.ExerciseEngine.getTypeLabel(ex.type) + ' — Question ' + (sessionIndex + 1))
      : (ex.taskTitle || ('Task ' + (sessionIndex + 1)));

    const headerEl = document.createElement('div');
    headerEl.className = 'exercise-header';
    headerEl.innerHTML =
      '<div class="exercise-kicker-row">' +
        '<span class="exercise-kicker">' + escapeHtml(kickerText) + '</span>' +
        '<span class="exercise-source-tag" id="exercise-source-tag"' + (showSourceMeta ? '' : ' hidden') + '>' +
          'Lesson ' + String(item.lessonNumber).padStart(2, '0') + ': ' + escapeHtml(item.lessonTitle) +
        '</span>' +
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
        // If user edits after a wrong attempt, let them re-check cleanly
        if (sessionMeta.checked && sessionStatus[sessionIndex] !== 'solved') {
          sessionMeta.checked = false;
          updateActionBarState();
        }
      }
    });

    stage.scrollTop = 0;
    renderPracticeChrome();
    updateActionBarState();
  }

  /* ========================================================================
     CHECKING, HINT, SHOW ANSWER, RESET, NEXT
     ======================================================================== */

  function revealExamTopicIfApplicable(item) {
    if (mode !== 'exam') return;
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

  function renderFeedbackBanner(kind, item, correctDisplay) {
    const slot = document.getElementById('feedback-slot');
    if (!slot) return;

    const ex = item.exercise;
    const audioText = ex.audioText || correctDisplay || '';
    const statusLabel = kind === 'correct'
      ? '✓ Correct! Well done.'
      : kind === 'revealed'
        ? 'Answer Revealed'
        : '✕ Not quite right. Check the rule below.';

    const showAnswerLine = Boolean(correctDisplay);
    const answerLabel = kind === 'correct' ? 'Answer: ' : 'Correct answer: ';

    slot.hidden = false;
    slot.innerHTML =
      '<div class="feedback-banner ' + kind + '">' +
        '<div class="feedback-top">' +
          '<span class="feedback-status">' + escapeHtml(statusLabel) + '</span>' +
          (audioText
            ? '<button type="button" class="btn-audio" id="feedback-listen-btn" title="Listen to correct sentence">' +
                '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' +
                  '<path d="M2.5 6v4h2.8l3.7 3V3L5.3 6H2.5z"/>' +
                  '<path d="M11.5 5.3a3.8 3.8 0 0 1 0 5.4"/>' +
                '</svg>' +
                '<span>Listen</span>' +
              '</button>'
            : '') +
        '</div>' +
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
  }

  function handleCheckAnswer() {
    if (sessionMeta.showingSummary || !sessionItems.length) return;
    const item = sessionItems[sessionIndex];
    const ex = item.exercise;
    const widgetEl = document.getElementById('active-widget-box');
    if (!widgetEl) return;

    const result = global.ExerciseEngine.checkAnswer(ex, widgetEl);
    if (result.empty) {
      showToast('Enter or select an answer first.', 'amber');
      return;
    }

    sessionMeta.checked = true;

    if (result.isCorrect) {
      sessionStatus[sessionIndex] = 'solved';
      progress.streak = (progress.streak || 0) + 1;
      if (progress.streak > (progress.bestStreak || 0)) {
        progress.bestStreak = progress.streak;
      }

      // Record completion unless user already clicked Show Answer on this attempt
      if (!sessionMeta.revealed) {
        progress.completed[ex.id] = {
          lessonId: item.lessonId,
          solvedAt: Date.now()
        };
      }

      // If in Mistakes Review and solved cleanly on first try without Show Answer, remove from mistakes!
      if (mode === 'mistakes' && !sessionMeta.revealed && !sessionMeta.hadWrongAttempt) {
        if (progress.mistakes[ex.id]) {
          delete progress.mistakes[ex.id];
          showToast('Mastered! Removed from your Mistakes queue.');
        }
      }

      saveProgress();
      revealExamTopicIfApplicable(item);
      renderFeedbackBanner('correct', item, result.correctDisplay);
      ensureLessonCompleteBanner(document.getElementById('exercise-stage'));
    } else {
      sessionMeta.hadWrongAttempt = true;
      sessionStatus[sessionIndex] = 'wrong';
      progress.streak = 0;

      // Add to mistakes queue
      const prev = progress.mistakes[ex.id];
      progress.mistakes[ex.id] = {
        lessonId: item.lessonId,
        wrongCount: prev ? (prev.wrongCount || 1) + 1 : 1,
        addedAt: prev ? prev.addedAt : Date.now()
      };

      saveProgress();
      revealExamTopicIfApplicable(item);
      renderFeedbackBanner('wrong', item, result.correctDisplay);
    }

    renderPracticeChrome();
    updateGlobalStatsUI();
    updateActionBarState();
  }

  function handleShowHint() {
    if (sessionMeta.showingSummary || !sessionItems.length) return;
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
    if (sessionMeta.showingSummary || !sessionItems.length) return;
    const item = sessionItems[sessionIndex];
    const ex = item.exercise;
    const widgetEl = document.getElementById('active-widget-box');
    if (!widgetEl) return;

    const correctDisplay = global.ExerciseEngine.showAnswer(ex, widgetEl);
    sessionMeta.checked = true;
    sessionMeta.revealed = true;
    progress.streak = 0;

    if (sessionStatus[sessionIndex] !== 'solved') {
      sessionStatus[sessionIndex] = 'wrong';
      // Revealing without solving keeps it in mistakes so user can practice again
      if (!progress.mistakes[ex.id]) {
        progress.mistakes[ex.id] = {
          lessonId: item.lessonId,
          wrongCount: 1,
          addedAt: Date.now()
        };
      }
    }

    saveProgress();
    revealExamTopicIfApplicable(item);
    renderFeedbackBanner('revealed', item, correctDisplay);
    renderPracticeChrome();
    updateGlobalStatsUI();
    updateActionBarState();
  }

  function handleResetExercise() {
    if (sessionMeta.showingSummary || !sessionItems.length) return;
    renderCurrentSessionExercise();
  }

  function handleNextTask() {
    if (sessionMeta.showingSummary || !sessionItems.length) return;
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
    sessionMeta.showingSummary = true;
    const stage = document.getElementById('exercise-stage');
    if (!stage) return;

    const total = sessionItems.length;
    let solved = 0;
    let wrong = 0;
    for (let i = 0; i < total; i += 1) {
      if (sessionStatus[i] === 'solved') solved += 1;
      else if (sessionStatus[i] === 'wrong') wrong += 1;
    }
    const accuracy = total > 0 ? Math.round((solved / total) * 100) : 0;

    if (mode === 'exam') {
      // Group breakdown by lesson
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

      stage.innerHTML =
        '<div class="summary-card exam-summary">' +
          '<div class="summary-header">' +
            '<div class="summary-badge-icon">' +
              '<svg viewBox="0 0 16 16" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2l1.8 3.6L14 6.2l-3 2.9.7 4.1L8 11.3 4.3 13.2 5 9.1 2 6.2l4.2-.6L8 2z"/></svg>' +
            '</div>' +
            '<div>' +
              '<h2>Mixed Exam Complete</h2>' +
              '<p>Here is how you performed across randomized grammar topics.</p>' +
            '</div>' +
          '</div>' +
          '<div class="summary-stats-grid">' +
            '<div class="stat-box"><div class="stat-value">' + solved + '/' + total + '</div><div class="stat-label">Correct</div></div>' +
            '<div class="stat-box"><div class="stat-value" style="color:var(--amber)">' + accuracy + '%</div><div class="stat-label">Score</div></div>' +
            '<div class="stat-box"><div class="stat-value" style="color:var(--red-soft)">' + wrong + '</div><div class="stat-label">Added to Mistakes</div></div>' +
          '</div>' +
          '<div class="exam-breakdown-list">' + breakdownHtml + '</div>' +
          '<div class="summary-actions">' +
            '<button type="button" class="btn btn-primary" id="summary-new-exam-btn">New Mixed Exam</button>' +
            (Object.keys(progress.mistakes).length
              ? '<button type="button" class="btn btn-secondary" id="summary-review-mistakes-btn">Review Mistakes (' + Object.keys(progress.mistakes).length + ')</button>'
              : '') +
            '<button type="button" class="btn btn-ghost" id="summary-back-lesson-btn">Back to Lessons</button>' +
          '</div>' +
        '</div>';

      stage.querySelector('#summary-new-exam-btn').addEventListener('click', startMixedExam);
      const revBtn = stage.querySelector('#summary-review-mistakes-btn');
      if (revBtn) revBtn.addEventListener('click', startMistakesReview);
      stage.querySelector('#summary-back-lesson-btn').addEventListener('click', function () {
        openLesson(currentLessonId || flatLessons[0].id, false);
      });
    } else if (mode === 'mistakes') {
      const remaining = Object.keys(progress.mistakes).length;
      stage.innerHTML =
        '<div class="summary-card">' +
          '<div class="summary-header">' +
            '<div class="summary-badge-icon">✓</div>' +
            '<div>' +
              '<h2>Mistakes Review Finished</h2>' +
              '<p>' + (remaining === 0
                ? 'Amazing work — your Mistakes queue is completely clear!'
                : 'You still have ' + remaining + ' item' + (remaining === 1 ? '' : 's') + ' left to master cleanly.') + '</p>' +
            '</div>' +
          '</div>' +
          '<div class="summary-actions">' +
            (remaining > 0 ? '<button type="button" class="btn btn-primary" id="summary-retry-mistakes-btn">Practice Remaining (' + remaining + ')</button>' : '') +
            '<button type="button" class="btn btn-secondary" id="summary-back-lesson-btn">Return to Current Lesson</button>' +
          '</div>' +
        '</div>';

      const retryBtn = stage.querySelector('#summary-retry-mistakes-btn');
      if (retryBtn) retryBtn.addEventListener('click', startMistakesReview);
      stage.querySelector('#summary-back-lesson-btn').addEventListener('click', function () {
        openLesson(currentLessonId || flatLessons[0].id, false);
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
      if (examBtn) examBtn.addEventListener('click', startMixedExam);
      stage.querySelector('#summary-review-lesson-btn').addEventListener('click', function () {
        sessionIndex = 0;
        renderCurrentSessionExercise();
      });
    }

    renderPracticeChrome();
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
            '<p>Any exercise you answer incorrectly will automatically appear here for targeted practice.</p>' +
          '</div>' +
        '</div>' +
        '<div class="summary-actions">' +
          '<button type="button" class="btn btn-primary" id="empty-mistakes-back-btn">Back to Lesson</button>' +
          '<button type="button" class="btn btn-secondary" id="empty-mistakes-exam-btn">Try Mixed Exam</button>' +
        '</div>' +
      '</div>';

    stage.querySelector('#empty-mistakes-back-btn').addEventListener('click', function () {
      openLesson(currentLessonId || flatLessons[0].id, false);
    });
    stage.querySelector('#empty-mistakes-exam-btn').addEventListener('click', startMixedExam);

    renderPracticeChrome();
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
     EVENT WIRING & KEYBOARD SHORTCUTS
     ======================================================================== */

  function wireEvents() {
    // Brand home button -> back to current lesson
    const brandBtn = document.getElementById('brand-home-btn');
    if (brandBtn) {
      brandBtn.addEventListener('click', function () {
        if (flatLessons.length) {
          openLesson(currentLessonId || flatLessons[0].id, false);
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
        const ok = global.confirm('Reset all completed tasks, streak, and mistakes history? This cannot be undone.');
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

    // Topbar Tasks dropdown toggle
    const tasksSelectorBtn = document.getElementById('tasks-selector-btn');
    if (tasksSelectorBtn) {
      tasksSelectorBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        toggleTasksDropdown();
      });
    }

    // Topbar right buttons
    const examBtn = document.getElementById('mixed-exam-btn');
    if (examBtn) examBtn.addEventListener('click', function () {
      closeTasksDropdown();
      startMixedExam();
    });

    const mistakesBtn = document.getElementById('mistakes-btn');
    if (mistakesBtn) mistakesBtn.addEventListener('click', function () {
      closeTasksDropdown();
      startMistakesReview();
    });

    const verbsBtn = document.getElementById('irregular-verbs-btn');
    if (verbsBtn) {
      verbsBtn.addEventListener('click', function () {
        closeLessonDropdown();
        closeTasksDropdown();
        if (global.IrregularVerbs) global.IrregularVerbs.open();
      });
    }

    // Theory panel toggle / close / mobile backdrop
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

    // Mode exit button
    const modeExitBtn = document.getElementById('mode-exit-btn');
    if (modeExitBtn) {
      modeExitBtn.addEventListener('click', function () {
        if (flatLessons.length) {
          openLesson(currentLessonId || flatLessons[0].id, false);
        }
      });
    }

    // Accent toggle in sub-bar
    const accentBtn = document.getElementById('accent-toggle-btn');
    if (accentBtn) {
      accentBtn.addEventListener('click', function () {
        if (global.SpeechManager) {
          global.SpeechManager.toggleAccent();
          syncAccentUi();
          showToast('Pronunciation accent set to ' + global.SpeechManager.getAccentLabel());
        }
      });
    }

    // Quick-jump pills & Tasks drawer rows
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

    // Bottom Action Bar buttons
    const btnCheck = document.getElementById('btn-check');
    const btnHint = document.getElementById('btn-hint');
    const btnShow = document.getElementById('btn-show-answer');
    const btnReset = document.getElementById('btn-reset');
    const btnNext = document.getElementById('btn-next');

    if (btnCheck) {
      btnCheck.addEventListener('click', function () {
        if (sessionMeta.checked) {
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
      // Escape closes modal or dropdowns
      if (e.key === 'Escape') {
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

      // Do not hijack shortcuts while Irregular Verbs modal is open
      if (global.IrregularVerbs && global.IrregularVerbs.isOpen()) return;
      if (sessionMeta.showingSummary || !sessionItems.length) return;

      const activeTag = document.activeElement ? document.activeElement.tagName : '';
      const isTyping = activeTag === 'INPUT' || activeTag === 'TEXTAREA';
      const item = sessionItems[sessionIndex];
      const widgetEl = document.getElementById('active-widget-box');

      // Enter jumps between multi-blank inputs (context-cloze), then checks answer, then advances to next task
      if (e.key === 'Enter') {
        // Ignore if focused on a specific button other than input/body/mc option
        if (activeTag === 'BUTTON' && !document.activeElement.classList.contains('mc-option-btn')) {
          return;
        }
        e.preventDefault();
        if (sessionMeta.checked) {
          handleNextTask();
          return;
        }
        if (widgetEl && activeTag === 'INPUT' && item && item.exercise.type === 'context-cloze') {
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
      if (!isTyping && item && item.exercise.type === 'multiple-choice' && /^[1-4]$/.test(e.key)) {
        if (widgetEl && global.ExerciseEngine.selectMcByNumber(widgetEl, item.exercise, Number(e.key))) {
          e.preventDefault();
          if (sessionMeta.checked && sessionStatus[sessionIndex] !== 'solved') {
            sessionMeta.checked = false;
            updateActionBarState();
          }
        }
        return;
      }

      // Backspace removes last tile in word-builder when not typing
      if (!isTyping && e.key === 'Backspace' && item && item.exercise.type === 'word-builder') {
        if (widgetEl && global.ExerciseEngine.handleWordBuilderBackspace(widgetEl, item.exercise)) {
          e.preventDefault();
        }
      }
    });

    // Keep mobile backdrop synchronized on window resize
    global.addEventListener('resize', function () {
      const backdropEl = document.getElementById('theory-backdrop');
      const theoryPane = document.getElementById('theory-pane');
      if (!backdropEl || !theoryPane) return;
      if (!isMobileViewport()) {
        backdropEl.hidden = true;
      } else {
        backdropEl.hidden = theoryPane.classList.contains('collapsed');
      }
    });
  }

  /* ========================================================================
     BOOTSTRAP
     ======================================================================== */

  async function init() {
    syncAccentUi();
    applyLayoutPreferences();
    initSplitter();
    wireEvents();
    if (global.IrregularVerbs) global.IrregularVerbs.init();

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

      // Lazily preload all remaining exercise files in background so global progress counts & dropdown are 100% accurate
      loadAllExerciseFiles().then(function () {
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
