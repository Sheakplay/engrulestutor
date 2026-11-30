/**
 * js/features.js
 * Modular feature engines for English Grammar Academy:
 * - SRS Spaced-Repetition Mistakes & Weakest Topics Radar
 * - Daily Practice Log, 12-Week Activity Heatmap & JSON Progress Backup
 * - Stats / Heatmap / Backup Modal
 * - Customizable Mixed Exam Builder
 * - Global Command Palette (Ctrl+K / Cmd+K)
 */
(function (global) {
  'use strict';

  const SRS_INTERVALS_DAYS = [0, 1, 3, 7];
  const MS_PER_DAY = 86400000;
  const BACKUP_KEYS = [
    'ega_progress_v1',
    'ega_irregular_verbs_v1',
    'ega_accent_v1',
    'ega_speech_rate_v1'
  ];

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

  /* ========================================================================
     1. SRS SPACED-REPETITION MISTAKES & WEAKEST TOPICS RADAR
     ======================================================================== */

  function normalizeMistakeRecord(rec, fallbackLessonId) {
    if (!rec || typeof rec !== 'object') return null;
    const now = Date.now();
    const srsLevel = typeof rec.srsLevel === 'number' && rec.srsLevel >= 0 && rec.srsLevel <= 3
      ? Math.floor(rec.srsLevel)
      : 0;
    const addedAt = typeof rec.addedAt === 'number' ? rec.addedAt : now;
    const nextReviewAt = typeof rec.nextReviewAt === 'number'
      ? rec.nextReviewAt
      : (srsLevel === 0 ? addedAt : addedAt + SRS_INTERVALS_DAYS[srsLevel] * MS_PER_DAY);
    return {
      lessonId: rec.lessonId || fallbackLessonId || '',
      wrongCount: typeof rec.wrongCount === 'number' && rec.wrongCount > 0 ? rec.wrongCount : 1,
      addedAt: addedAt,
      srsLevel: srsLevel,
      nextReviewAt: nextReviewAt
    };
  }

  function normalizeAllMistakes(progress) {
    if (!progress || !progress.mistakes || typeof progress.mistakes !== 'object') return;
    Object.keys(progress.mistakes).forEach(function (exId) {
      const normalized = normalizeMistakeRecord(progress.mistakes[exId]);
      if (normalized) {
        progress.mistakes[exId] = normalized;
      } else {
        delete progress.mistakes[exId];
      }
    });
  }

  function recordMistakeWrong(progress, exId, lessonId) {
    if (!progress.mistakes || typeof progress.mistakes !== 'object') {
      progress.mistakes = {};
    }
    const prev = progress.mistakes[exId];
    const now = Date.now();
    progress.mistakes[exId] = {
      lessonId: lessonId || (prev && prev.lessonId) || '',
      wrongCount: prev ? (prev.wrongCount || 1) + 1 : 1,
      addedAt: prev && typeof prev.addedAt === 'number' ? prev.addedAt : now,
      srsLevel: 0,
      nextReviewAt: now
    };
    return progress.mistakes[exId];
  }

  function advanceMistakeSRS(progress, exId) {
    if (!progress.mistakes || !progress.mistakes[exId]) return null;
    const rec = normalizeMistakeRecord(progress.mistakes[exId]);
    if (!rec) return null;
    const nextLevel = (rec.srsLevel || 0) + 1;
    if (nextLevel >= 4) {
      delete progress.mistakes[exId];
      return { mastered: true, nextLevel: 4, nextDays: 0 };
    }
    const nextDays = SRS_INTERVALS_DAYS[nextLevel] || 1;
    rec.srsLevel = nextLevel;
    rec.nextReviewAt = Date.now() + nextDays * MS_PER_DAY;
    progress.mistakes[exId] = rec;
    return { mastered: false, nextLevel: nextLevel, nextDays: nextDays };
  }

  function getDueMistakeIds(progress, now) {
    const ts = typeof now === 'number' ? now : Date.now();
    if (!progress || !progress.mistakes) return [];
    return Object.keys(progress.mistakes).filter(function (exId) {
      const rec = progress.mistakes[exId];
      if (!rec) return false;
      const dueAt = typeof rec.nextReviewAt === 'number' ? rec.nextReviewAt : 0;
      return dueAt <= ts;
    });
  }

  function getAllMistakeIds(progress) {
    if (!progress || !progress.mistakes) return [];
    return Object.keys(progress.mistakes);
  }

  function getMistakeCounts(progress, now) {
    const all = getAllMistakeIds(progress);
    const due = getDueMistakeIds(progress, now);
    return { due: due.length, total: all.length };
  }

  function formatSrsStatus(rec) {
    if (!rec) return 'Due now';
    const lvl = rec.srsLevel || 0;
    const diffMs = (rec.nextReviewAt || 0) - Date.now();
    if (diffMs <= 0) {
      return 'Due now · Box ' + (lvl + 1) + '/4';
    }
    const days = Math.max(1, Math.ceil(diffMs / MS_PER_DAY));
    return 'Next in ' + days + 'd · Box ' + (lvl + 1) + '/4';
  }

  function getWeakestTopics(progress, flatLessons, limit) {
    const maxItems = typeof limit === 'number' ? limit : 5;
    if (!progress || !progress.mistakes || !Array.isArray(flatLessons)) return [];
    const now = Date.now();
    const byLesson = {};

    Object.keys(progress.mistakes).forEach(function (exId) {
      const rec = progress.mistakes[exId];
      if (!rec || !rec.lessonId) return;
      if (!byLesson[rec.lessonId]) {
        byLesson[rec.lessonId] = {
          lessonId: rec.lessonId,
          mistakeCount: 0,
          dueCount: 0,
          totalWrongs: 0
        };
      }
      byLesson[rec.lessonId].mistakeCount += 1;
      byLesson[rec.lessonId].totalWrongs += (rec.wrongCount || 1);
      if ((rec.nextReviewAt || 0) <= now) {
        byLesson[rec.lessonId].dueCount += 1;
      }
    });

    const list = Object.keys(byLesson).map(function (lid) {
      const meta = flatLessons.find(function (l) { return l.id === lid; });
      if (!meta) return null;
      return {
        lessonId: lid,
        lessonNumber: meta.number,
        lessonTitle: meta.title,
        level: meta.level,
        mistakeCount: byLesson[lid].mistakeCount,
        dueCount: byLesson[lid].dueCount,
        totalWrongs: byLesson[lid].totalWrongs
      };
    }).filter(Boolean);

    list.sort(function (a, b) {
      if (b.mistakeCount !== a.mistakeCount) return b.mistakeCount - a.mistakeCount;
      if (b.totalWrongs !== a.totalWrongs) return b.totalWrongs - a.totalWrongs;
      return a.lessonNumber - b.lessonNumber;
    });

    return list.slice(0, maxItems);
  }

  /* ========================================================================
     2. DAILY PRACTICE LOG, 12-WEEK ACTIVITY HEATMAP & JSON BACKUP
     ======================================================================== */

  function getDateKey(dateObj) {
    const d = dateObj || new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function recordDailyPractice(progress, delta) {
    if (!progress) return;
    if (!progress.dailyLog || typeof progress.dailyLog !== 'object') {
      progress.dailyLog = {};
    }
    const key = getDateKey(new Date());
    progress.dailyLog[key] = (progress.dailyLog[key] || 0) + (typeof delta === 'number' ? delta : 1);
  }

  function getTodayCount(progress) {
    if (!progress || !progress.dailyLog) return 0;
    return Number(progress.dailyLog[getDateKey(new Date())]) || 0;
  }

  function getDailyStreak(progress) {
    if (!progress || !progress.dailyLog) return 0;
    const log = progress.dailyLog;
    const cursor = new Date();
    cursor.setHours(12, 0, 0, 0);

    // If user hasn't solved anything yet today, check if yesterday keeps streak alive
    if (!(Number(log[getDateKey(cursor)]) > 0)) {
      cursor.setDate(cursor.getDate() - 1);
      if (!(Number(log[getDateKey(cursor)]) > 0)) {
        return 0;
      }
    }

    let streak = 0;
    while (streak < 3650) {
      const key = getDateKey(cursor);
      if (Number(log[key]) > 0) {
        streak += 1;
        cursor.setDate(cursor.getDate() - 1);
      } else {
        break;
      }
    }
    return streak;
  }

  function buildHeatmapCells(progress, weeks) {
    const totalWeeks = typeof weeks === 'number' ? weeks : 12;
    const totalDays = totalWeeks * 7;
    const log = (progress && progress.dailyLog) || {};
    const cells = [];

    const today = new Date();
    today.setHours(12, 0, 0, 0);

    for (let i = totalDays - 1; i >= 0; i -= 1) {
      const d = new Date(today.getTime() - i * MS_PER_DAY);
      const key = getDateKey(d);
      const count = Number(log[key]) || 0;
      let level = 0;
      if (count >= 15) level = 4;
      else if (count >= 10) level = 3;
      else if (count >= 5) level = 2;
      else if (count >= 1) level = 1;

      cells.push({
        date: key,
        count: count,
        level: level,
        isToday: i === 0
      });
    }
    return cells;
  }

  function exportBackupJson() {
    const storage = {};
    BACKUP_KEYS.forEach(function (k) {
      try {
        const val = global.localStorage.getItem(k);
        if (val !== null) {
          storage[k] = val;
        }
      } catch (_) {
        // Ignore storage read error
      }
    });

    const payload = {
      app: 'English Grammar Academy',
      version: 2,
      exportedAt: new Date().toISOString(),
      storage: storage
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'english-grammar-academy-backup-' + getDateKey(new Date()) + '.json';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      if (a.parentNode) a.parentNode.removeChild(a);
      URL.revokeObjectURL(url);
    }, 100);
  }

  function validateAndImportBackup(rawText) {
    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch (err) {
      return { ok: false, error: 'Invalid JSON file.' };
    }
    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, error: 'Backup file structure is not valid.' };
    }

    const restoredKeys = [];

    // Support both wrapped { storage: { ega_... } } and direct progress object
    if (parsed.storage && typeof parsed.storage === 'object') {
      BACKUP_KEYS.forEach(function (key) {
        if (Object.prototype.hasOwnProperty.call(parsed.storage, key)) {
          const rawVal = parsed.storage[key];
          if (typeof rawVal === 'string') {
            // Validate JSON-encoded keys before saving
            if (key === 'ega_progress_v1' || key === 'ega_irregular_verbs_v1') {
              try {
                const check = JSON.parse(rawVal);
                if (!check || typeof check !== 'object') return;
              } catch (_) {
                return;
              }
            }
            global.localStorage.setItem(key, rawVal);
            restoredKeys.push(key);
          } else if (rawVal && typeof rawVal === 'object') {
            global.localStorage.setItem(key, JSON.stringify(rawVal));
            restoredKeys.push(key);
          }
        }
      });
    } else if (parsed.completed && typeof parsed.completed === 'object') {
      global.localStorage.setItem('ega_progress_v1', JSON.stringify(parsed));
      restoredKeys.push('ega_progress_v1');
    }

    if (!restoredKeys.length) {
      return { ok: false, error: 'No recognizable English Grammar Academy data found in file.' };
    }

    if (global.IrregularVerbs && typeof global.IrregularVerbs.reloadFromStorage === 'function') {
      global.IrregularVerbs.reloadFromStorage();
    }

    return { ok: true, restoredKeys: restoredKeys };
  }

  /* ========================================================================
     3. STATS, HEATMAP & BACKUP MODAL
     ======================================================================== */

  let statsCtx = null;

  function isStatsModalOpen() {
    const modal = document.getElementById('stats-modal');
    return Boolean(modal && !modal.hidden);
  }

  function closeStatsModal() {
    const modal = document.getElementById('stats-modal');
    if (modal) modal.hidden = true;
  }

  function renderStatsModalBody() {
    const body = document.getElementById('stats-modal-body');
    if (!body || !statsCtx) return;

    const progress = statsCtx.getProgress();
    const flatLessons = statsCtx.getFlatLessons();
    const totals = statsCtx.getTotals();
    const todayCount = getTodayCount(progress);
    const dailyGoal = Number(progress.dailyGoal) || 15;
    const goalPct = Math.min(100, Math.round((todayCount / dailyGoal) * 100));
    const dailyStreak = getDailyStreak(progress);
    const cells = buildHeatmapCells(progress, 12);
    const weakest = getWeakestTopics(progress, flatLessons, 5);
    const autoRead = Boolean(progress.autoRead);

    const goalOptions = [10, 15, 20, 30].map(function (val) {
      return '<button type="button" class="filter-chip' + (dailyGoal === val ? ' active' : '') + '" data-daily-goal="' + val + '">' + val + '/day</button>';
    }).join('');

    // Build 12 week columns of 7 days
    const columnsHtml = [];
    for (let w = 0; w < 12; w += 1) {
      const colCells = cells.slice(w * 7, w * 7 + 7);
      const colHtml = colCells.map(function (c) {
        const tip = c.date + ': ' + c.count + ' exercise' + (c.count === 1 ? '' : 's');
        return '<span class="heatmap-cell lvl-' + c.level + (c.isToday ? ' is-today' : '') + '" title="' + escapeHtml(tip) + '" data-tip="' + escapeHtml(tip) + '"></span>';
      }).join('');
      columnsHtml.push('<div class="heatmap-col">' + colHtml + '</div>');
    }

    const weakestHtml = weakest.length
      ? weakest.map(function (w) {
          return (
            '<div class="weak-topic-row">' +
              '<div class="weak-topic-info">' +
                '<span class="dd-num">' + String(w.lessonNumber).padStart(2, '0') + '</span>' +
                '<span class="weak-topic-title">' + escapeHtml(w.lessonTitle) + '</span>' +
                '<span class="weak-topic-badge">' + w.mistakeCount + ' mistake' + (w.mistakeCount === 1 ? '' : 's') + '</span>' +
              '</div>' +
              '<button type="button" class="btn btn-ghost weak-jump-btn" data-jump-lesson="' + escapeHtml(w.lessonId) + '">Open →</button>' +
            '</div>'
          );
        }).join('')
      : '<div class="stats-empty-note">No active mistakes yet — great accuracy!</div>';

    body.innerHTML =
      '<div class="stats-section">' +
        '<div class="stats-goal-header">' +
          '<div>' +
            '<h3 class="stats-section-title">Daily Practice Goal</h3>' +
            '<p class="stats-section-sub">' +
              (todayCount >= dailyGoal
                ? 'Goal reached today! Keep the momentum going.'
                : (dailyGoal - todayCount) + ' more exercise' + ((dailyGoal - todayCount) === 1 ? '' : 's') + ' to hit today’s goal.') +
            '</p>' +
          '</div>' +
          '<div class="verbs-filter-chips" id="stats-goal-chips">' + goalOptions + '</div>' +
        '</div>' +
        '<div class="daily-goal-bar-wrap">' +
          '<div class="daily-goal-track"><div class="daily-goal-fill" style="width:' + goalPct + '%"></div></div>' +
          '<span class="daily-goal-label">' + todayCount + ' / ' + dailyGoal + ' (' + goalPct + '%)</span>' +
        '</div>' +
        '<div class="stats-kpi-grid">' +
          '<div class="stat-box"><div class="stat-value" style="color:var(--green)">' + totals.completed + ' / ' + totals.total + '</div><div class="stat-label">Grammar Solved</div></div>' +
          '<div class="stat-box"><div class="stat-value" style="color:var(--amber)">' + dailyStreak + 'd</div><div class="stat-label">Daily Streak</div></div>' +
          '<div class="stat-box"><div class="stat-value" style="color:var(--blue)">' + (progress.bestStreak || 0) + '</div><div class="stat-label">Best Combo</div></div>' +
          '<div class="stat-box"><div class="stat-value" style="color:var(--teal)">' + todayCount + '</div><div class="stat-label">Solved Today</div></div>' +
        '</div>' +
      '</div>' +

      '<div class="stats-section">' +
        '<div class="stats-section-head">' +
          '<h3 class="stats-section-title">12-Week Activity Heatmap</h3>' +
          '<span class="heatmap-hover-readout" id="heatmap-hover-readout">Hover a square to inspect</span>' +
        '</div>' +
        '<div class="heatmap-grid" id="stats-heatmap-grid">' + columnsHtml.join('') + '</div>' +
        '<div class="heatmap-legend">' +
          '<span>Less</span>' +
          '<span class="heatmap-cell lvl-0"></span>' +
          '<span class="heatmap-cell lvl-1"></span>' +
          '<span class="heatmap-cell lvl-2"></span>' +
          '<span class="heatmap-cell lvl-3"></span>' +
          '<span class="heatmap-cell lvl-4"></span>' +
          '<span>More</span>' +
        '</div>' +
      '</div>' +

      '<div class="stats-section">' +
        '<div class="stats-section-head">' +
          '<h3 class="stats-section-title">Weakest Topics Radar</h3>' +
          (weakest.length
            ? '<button type="button" class="btn btn-primary btn-compact" id="stats-drill-weakest-btn">Drill Weakest 10 →</button>'
            : '') +
        '</div>' +
        '<div class="weak-topics-list">' + weakestHtml + '</div>' +
      '</div>' +

      '<div class="stats-section stats-prefs-row">' +
        '<label class="toggle-switch-row">' +
          '<input type="checkbox" id="stats-autoread-toggle"' + (autoRead ? ' checked' : '') + '>' +
          '<span class="toggle-switch-slider"></span>' +
          '<span class="toggle-switch-text"><strong>Auto-read correct answers</strong> — speak example audio automatically when you solve a task</span>' +
        '</label>' +
      '</div>' +

      '<div class="stats-section stats-backup-section">' +
        '<div>' +
          '<h3 class="stats-section-title">Progress Backup &amp; Restore</h3>' +
          '<p class="stats-section-sub">Export all grammar progress, SRS mistakes, activity heatmap, and irregular verbs mastery to JSON.</p>' +
        '</div>' +
        '<div class="stats-backup-actions">' +
          '<button type="button" class="btn btn-secondary" id="stats-export-btn">Export Progress (.json)</button>' +
          '<button type="button" class="btn btn-secondary" id="stats-import-btn">Import Progress (.json)</button>' +
        '</div>' +
      '</div>';

    // Wire interactive elements inside modal
    const goalChips = body.querySelector('#stats-goal-chips');
    if (goalChips) {
      goalChips.addEventListener('click', function (e) {
        const btn = e.target.closest('[data-daily-goal]');
        if (!btn) return;
        const val = Number(btn.getAttribute('data-daily-goal'));
        if (val > 0) {
          statsCtx.setDailyGoal(val);
          renderStatsModalBody();
        }
      });
    }

    const heatmap = body.querySelector('#stats-heatmap-grid');
    const readout = body.querySelector('#heatmap-hover-readout');
    if (heatmap && readout) {
      heatmap.addEventListener('mouseover', function (e) {
        const cell = e.target.closest('.heatmap-cell');
        if (cell) readout.textContent = cell.getAttribute('data-tip') || '';
      });
      heatmap.addEventListener('mouseleave', function () {
        readout.textContent = 'Hover a square to inspect';
      });
    }

    body.querySelectorAll('[data-jump-lesson]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const lid = btn.getAttribute('data-jump-lesson');
        closeStatsModal();
        if (lid && statsCtx.openLesson) statsCtx.openLesson(lid);
      });
    });

    const drillBtn = body.querySelector('#stats-drill-weakest-btn');
    if (drillBtn) {
      drillBtn.addEventListener('click', function () {
        closeStatsModal();
        if (statsCtx.drillWeakest) statsCtx.drillWeakest();
      });
    }

    const autoReadToggle = body.querySelector('#stats-autoread-toggle');
    if (autoReadToggle) {
      autoReadToggle.addEventListener('change', function () {
        if (statsCtx.setAutoRead) statsCtx.setAutoRead(autoReadToggle.checked);
      });
    }

    const exportBtn = body.querySelector('#stats-export-btn');
    if (exportBtn) {
      exportBtn.addEventListener('click', function () {
        exportBackupJson();
        if (statsCtx.showToast) statsCtx.showToast('Progress backup downloaded (.json).');
      });
    }

    const importBtn = body.querySelector('#stats-import-btn');
    const fileInput = document.getElementById('stats-import-file');
    if (importBtn && fileInput) {
      importBtn.addEventListener('click', function () {
        fileInput.value = '';
        fileInput.click();
      });
    }
  }

  function initStatsModal(ctx) {
    statsCtx = ctx;
    const modal = document.getElementById('stats-modal');
    const closeBtn = document.getElementById('stats-modal-close');
    const fileInput = document.getElementById('stats-import-file');

    if (closeBtn) closeBtn.addEventListener('click', closeStatsModal);
    if (modal) {
      modal.addEventListener('click', function (e) {
        if (e.target === modal) closeStatsModal();
      });
    }
    if (fileInput) {
      fileInput.addEventListener('change', function () {
        const file = fileInput.files && fileInput.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = function () {
          const res = validateAndImportBackup(String(reader.result || ''));
          if (!res.ok) {
            if (statsCtx && statsCtx.showToast) statsCtx.showToast(res.error, 'red');
            return;
          }
          if (statsCtx && statsCtx.onBackupImported) {
            statsCtx.onBackupImported(res.restoredKeys);
          }
          renderStatsModalBody();
        };
        reader.onerror = function () {
          if (statsCtx && statsCtx.showToast) statsCtx.showToast('Could not read the selected file.', 'red');
        };
        reader.readAsText(file);
      });
    }
  }

  function openStatsModal() {
    const modal = document.getElementById('stats-modal');
    if (!modal) return;
    renderStatsModalBody();
    modal.hidden = false;
  }

  /* ========================================================================
     4. CUSTOMIZABLE MIXED EXAM BUILDER
     ======================================================================== */

  function matchesLevelFilter(lessonLevel, filterKey) {
    if (!filterKey || filterKey === 'all') return true;
    const lvl = String(lessonLevel || '').toUpperCase();
    if (filterKey === 'A2-B1') {
      return lvl.indexOf('A2') !== -1 || lvl === 'B1';
    }
    if (filterKey === 'B1-B2') {
      return lvl.indexOf('B1') !== -1 || lvl === 'A2–B2' || lvl === 'A2-B2';
    }
    if (filterKey === 'B2') {
      return lvl.indexOf('B2') !== -1;
    }
    return true;
  }

  function renderExamSetupCard(stage, opts) {
    const modules = opts.curriculum ? (opts.curriculum.modules || []) : [];
    const lessonExercisesCache = opts.lessonExercisesCache || {};
    const examHistory = Array.isArray(opts.examHistory) ? opts.examHistory : [];

    const state = {
      selectedModules: modules.map(function (m) { return m.id; }),
      level: 'all',
      count: 15,
      strict: false,
      timed: false
    };

    function countAvailable() {
      let total = 0;
      modules.forEach(function (mod) {
        if (state.selectedModules.indexOf(mod.id) === -1) return;
        (mod.lessons || []).forEach(function (lesson) {
          if (!matchesLevelFilter(lesson.level, state.level)) return;
          const list = lessonExercisesCache[lesson.id];
          if (Array.isArray(list)) total += list.length;
        });
      });
      return total;
    }

    function updateUiCounts() {
      const avail = countAvailable();
      const badge = stage.querySelector('#exam-avail-count');
      const startBtn = stage.querySelector('#exam-start-btn');
      if (badge) {
        badge.textContent = avail + ' matching exercise' + (avail === 1 ? '' : 's') + ' available';
        badge.classList.toggle('is-empty', avail === 0);
      }
      if (startBtn) {
        startBtn.disabled = avail === 0;
        const actualCount = Math.min(state.count, avail);
        startBtn.innerHTML = '<span>Start Exam (' + (actualCount || state.count) + ' Qs) →</span>';
      }
    }

    const modulesHtml = modules.map(function (mod) {
      return (
        '<label class="exam-module-check">' +
          '<input type="checkbox" value="' + escapeHtml(mod.id) + '" checked>' +
          '<span>' + escapeHtml(mod.title) + '</span>' +
        '</label>'
      );
    }).join('');

    let bestScore = null;
    examHistory.forEach(function (h) {
      if (bestScore === null || h.accuracy > bestScore) bestScore = h.accuracy;
    });

    const historyHtml = examHistory.length
      ? examHistory.slice(0, 5).map(function (h) {
          const d = new Date(h.date || Date.now());
          const dateStr = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
          const tags = [];
          if (h.strict) tags.push('Strict');
          if (h.timed) tags.push('Timed');
          const color = h.accuracy >= 80 ? 'var(--green)' : (h.accuracy >= 50 ? 'var(--amber)' : 'var(--red-soft)');
          return (
            '<div class="exam-history-row">' +
              '<span class="exam-history-date">' + escapeHtml(dateStr) + '</span>' +
              '<span class="exam-history-tags">' + (tags.length ? escapeHtml(tags.join(' · ')) : 'Standard') + '</span>' +
              '<span class="exam-history-score" style="color:' + color + '">' + h.solved + '/' + h.total + ' (' + h.accuracy + '%)</span>' +
            '</div>'
          );
        }).join('')
      : '<div class="stats-empty-note">No completed exams yet. Customize your exam above and hit Start!</div>';

    stage.innerHTML =
      '<div class="summary-card exam-setup-card">' +
        '<div class="summary-header">' +
          '<div class="summary-badge-icon">' +
            '<svg viewBox="0 0 16 16" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
              '<path d="M2 4h3l2 4 2-4h5"/><path d="M12 2l2 2-2 2"/><path d="M2 12h3l2-4 2 4h5"/><path d="M12 10l2 2-2 2"/>' +
            '</svg>' +
          '</div>' +
          '<div>' +
            '<h2>Mixed Exam Builder</h2>' +
            '<p>Choose modules, difficulty level, length, and exam rules. Theory stays locked until you answer.</p>' +
          '</div>' +
        '</div>' +

        '<div class="exam-setup-section">' +
          '<div class="exam-setup-label-row">' +
            '<span class="exam-setup-label">Modules</span>' +
            '<div class="exam-quick-links">' +
              '<button type="button" class="exam-link-btn" id="exam-mod-all">Select All</button>' +
              '<button type="button" class="exam-link-btn" id="exam-mod-tenses">Tenses Only</button>' +
            '</div>' +
          '</div>' +
          '<div class="exam-modules-grid" id="exam-modules-grid">' + modulesHtml + '</div>' +
        '</div>' +

        '<div class="exam-setup-row">' +
          '<div class="exam-setup-group">' +
            '<span class="exam-setup-label">Level</span>' +
            '<div class="verbs-filter-chips" id="exam-level-chips">' +
              '<button type="button" class="filter-chip active" data-level="all">All</button>' +
              '<button type="button" class="filter-chip" data-level="A2-B1">A2–B1</button>' +
              '<button type="button" class="filter-chip" data-level="B1-B2">B1–B2</button>' +
              '<button type="button" class="filter-chip" data-level="B2">B2</button>' +
            '</div>' +
          '</div>' +
          '<div class="exam-setup-group">' +
            '<span class="exam-setup-label">Questions</span>' +
            '<div class="verbs-filter-chips" id="exam-count-chips">' +
              '<button type="button" class="filter-chip" data-count="10">10</button>' +
              '<button type="button" class="filter-chip active" data-count="15">15</button>' +
              '<button type="button" class="filter-chip" data-count="25">25</button>' +
            '</div>' +
          '</div>' +
        '</div>' +

        '<div class="exam-toggles-grid">' +
          '<label class="toggle-switch-row">' +
            '<input type="checkbox" id="exam-strict-toggle">' +
            '<span class="toggle-switch-slider"></span>' +
            '<span class="toggle-switch-text"><strong>Strict Mode</strong> — hide hints &amp; explanations until final report</span>' +
          '</label>' +
          '<label class="toggle-switch-row">' +
            '<input type="checkbox" id="exam-timer-toggle">' +
            '<span class="toggle-switch-slider"></span>' +
            '<span class="toggle-switch-text"><strong>Exam Timer</strong> — live countdown (1 min per question)</span>' +
          '</label>' +
        '</div>' +

        '<div class="exam-setup-footer">' +
          '<span class="exam-avail-badge" id="exam-avail-count">0 matching exercises available</span>' +
          '<div class="summary-actions">' +
            '<button type="button" class="btn btn-primary" id="exam-start-btn"><span>Start Exam →</span></button>' +
            '<button type="button" class="btn btn-ghost" id="exam-cancel-btn">Back to Lesson</button>' +
          '</div>' +
        '</div>' +

        '<div class="exam-history-box">' +
          '<div class="exam-setup-label-row">' +
            '<span class="exam-setup-label">Recent Exam Runs</span>' +
            (bestScore !== null ? '<span class="exam-best-pill">Best: ' + bestScore + '%</span>' : '') +
          '</div>' +
          '<div class="exam-history-list">' + historyHtml + '</div>' +
        '</div>' +
      '</div>';

    // Wire events
    const modGrid = stage.querySelector('#exam-modules-grid');
    if (modGrid) {
      modGrid.addEventListener('change', function () {
        state.selectedModules = Array.from(modGrid.querySelectorAll('input[type="checkbox"]:checked'))
          .map(function (cb) { return cb.value; });
        updateUiCounts();
      });
    }

    const modAllBtn = stage.querySelector('#exam-mod-all');
    if (modAllBtn && modGrid) {
      modAllBtn.addEventListener('click', function () {
        modGrid.querySelectorAll('input[type="checkbox"]').forEach(function (cb) { cb.checked = true; });
        state.selectedModules = modules.map(function (m) { return m.id; });
        updateUiCounts();
      });
    }

    const modTensesBtn = stage.querySelector('#exam-mod-tenses');
    if (modTensesBtn && modGrid) {
      modTensesBtn.addEventListener('click', function () {
        const tenseIds = ['present-tenses', 'past-tenses', 'future-tenses', 'tense-contrasts'];
        modGrid.querySelectorAll('input[type="checkbox"]').forEach(function (cb) {
          cb.checked = tenseIds.indexOf(cb.value) !== -1;
        });
        state.selectedModules = modules
          .map(function (m) { return m.id; })
          .filter(function (id) { return tenseIds.indexOf(id) !== -1; });
        updateUiCounts();
      });
    }

    const levelChips = stage.querySelector('#exam-level-chips');
    if (levelChips) {
      levelChips.addEventListener('click', function (e) {
        const chip = e.target.closest('[data-level]');
        if (!chip) return;
        levelChips.querySelectorAll('.filter-chip').forEach(function (c) { c.classList.remove('active'); });
        chip.classList.add('active');
        state.level = chip.getAttribute('data-level') || 'all';
        updateUiCounts();
      });
    }

    const countChips = stage.querySelector('#exam-count-chips');
    if (countChips) {
      countChips.addEventListener('click', function (e) {
        const chip = e.target.closest('[data-count]');
        if (!chip) return;
        countChips.querySelectorAll('.filter-chip').forEach(function (c) { c.classList.remove('active'); });
        chip.classList.add('active');
        state.count = Number(chip.getAttribute('data-count')) || 15;
        updateUiCounts();
      });
    }

    const strictToggle = stage.querySelector('#exam-strict-toggle');
    if (strictToggle) {
      strictToggle.addEventListener('change', function () {
        state.strict = strictToggle.checked;
      });
    }

    const timerToggle = stage.querySelector('#exam-timer-toggle');
    if (timerToggle) {
      timerToggle.addEventListener('change', function () {
        state.timed = timerToggle.checked;
      });
    }

    const startBtn = stage.querySelector('#exam-start-btn');
    if (startBtn) {
      startBtn.addEventListener('click', function () {
        if (opts.onStart) opts.onStart(Object.assign({}, state));
      });
    }

    const cancelBtn = stage.querySelector('#exam-cancel-btn');
    if (cancelBtn) {
      cancelBtn.addEventListener('click', function () {
        if (opts.onCancel) opts.onCancel();
      });
    }

    updateUiCounts();
  }

  /* ========================================================================
     5. GLOBAL COMMAND PALETTE (Ctrl+K / Cmd+K)
     ======================================================================== */

  let cmdCtx = null;
  let cmdResults = [];
  let cmdActiveIndex = 0;
  const headingIndexCache = {}; // lessonId -> [{ id, level, text }]
  let headingIndexingStarted = false;

  function isCommandPaletteOpen() {
    const modal = document.getElementById('cmd-palette-modal');
    return Boolean(modal && !modal.hidden);
  }

  function closeCommandPalette() {
    const modal = document.getElementById('cmd-palette-modal');
    if (modal) modal.hidden = true;
  }

  function fuzzyScore(query, text) {
    if (!query) return 1;
    const q = query.toLowerCase().trim();
    const t = String(text || '').toLowerCase();
    if (!q) return 1;
    if (t === q) return 100;
    if (t.indexOf(q) === 0) return 80;
    const idx = t.indexOf(q);
    if (idx !== -1) return 60 - Math.min(20, idx * 0.25);

    // Multi-word AND match
    const tokens = q.split(/\s+/).filter(Boolean);
    if (tokens.length > 1) {
      let matched = 0;
      for (let i = 0; i < tokens.length; i += 1) {
        if (t.indexOf(tokens[i]) !== -1) matched += 1;
      }
      if (matched === tokens.length) return 45;
    }

    // Subsequence match
    let qi = 0;
    for (let ti = 0; ti < t.length && qi < q.length; ti += 1) {
      if (t[ti] === q[qi]) qi += 1;
    }
    if (qi === q.length && q.length >= 2) return 20;
    return 0;
  }

  function indexRuleHeadingsLazy() {
    if (headingIndexingStarted || !cmdCtx) return;
    headingIndexingStarted = true;
    const flatLessons = cmdCtx.getFlatLessons();
    if (!flatLessons.length || !cmdCtx.loadRule) return;

    Promise.allSettled(flatLessons.map(function (lesson) {
      return cmdCtx.loadRule(lesson.ruleFile).then(function (md) {
        if (global.MarkdownParser && typeof global.MarkdownParser.extractHeadings === 'function') {
          headingIndexCache[lesson.id] = global.MarkdownParser.extractHeadings(md) || [];
        }
      });
    })).then(function () {
      if (isCommandPaletteOpen()) {
        const input = document.getElementById('cmd-palette-input');
        renderCommandResults(input ? input.value : '');
      }
    });
  }

  function buildCommandItems(query) {
    if (!cmdCtx) return [];
    const q = String(query || '').trim();
    const items = [];
    const mistakeCounts = cmdCtx.getMistakeCounts ? cmdCtx.getMistakeCounts() : { due: 0, total: 0 };

    // 1. Quick Actions
    const actions = [
      {
        kind: 'action',
        category: 'Action',
        title: 'Start Mixed Exam',
        subtitle: 'Customize modules, level, strict mode & timer',
        keywords: 'exam test quiz mixed random',
        run: function () { cmdCtx.openExamSetup(); }
      },
      {
        kind: 'action',
        category: 'Action',
        title: 'Start Dictation / Listening Mode',
        subtitle: 'Type spoken sentences with 0.75x slow playback',
        keywords: 'dictation listen audio speaking ear',
        run: function () { cmdCtx.startDictation(); }
      },
      {
        kind: 'action',
        category: 'Action',
        title: 'Review Mistakes (SRS)',
        subtitle: mistakeCounts.due + ' due today · ' + mistakeCounts.total + ' total queued',
        keywords: 'mistakes review srs errors wrong drill',
        run: function () { cmdCtx.startMistakesReview(); }
      },
      {
        kind: 'action',
        category: 'Action',
        title: 'Open Irregular Verbs Trainer',
        subtitle: '122 verbs reference table & 3 drill modes',
        keywords: 'irregular verbs v1 v2 v3 past participle trainer',
        run: function () { if (global.IrregularVerbs) global.IrregularVerbs.open('practice'); }
      },
      {
        kind: 'action',
        category: 'Action',
        title: 'Progress, 12-Week Heatmap & JSON Backup',
        subtitle: 'Daily goal, weakest topics radar, export/import backup',
        keywords: 'stats progress heatmap backup export import goal streak',
        run: function () { openStatsModal(); }
      },
      {
        kind: 'action',
        category: 'Action',
        title: 'Toggle Theory Panel',
        subtitle: 'Show or collapse the grammar theory sheet (Shortcut: T)',
        keywords: 'theory panel toggle hide show rules',
        run: function () { cmdCtx.toggleTheory(); }
      }
    ];

    actions.forEach(function (act) {
      const score = q
        ? Math.max(fuzzyScore(q, act.title), fuzzyScore(q, act.keywords) * 0.9, fuzzyScore(q, act.subtitle) * 0.7)
        : 90;
      if (score > 0) {
        items.push(Object.assign({ score: score }, act));
      }
    });

    // 2. Lessons + Headings
    const flatLessons = cmdCtx.getFlatLessons();
    flatLessons.forEach(function (lesson) {
      const lessonLabel = String(lesson.number).padStart(2, '0') + ' ' + lesson.title;
      const score = q
        ? Math.max(
            fuzzyScore(q, lessonLabel) * 1.05,
            fuzzyScore(q, lesson.shortDesc) * 0.85,
            fuzzyScore(q, lesson.moduleTitle) * 0.7,
            fuzzyScore(q, lesson.level) * 0.6
          )
        : 70 - lesson.number * 0.1;

      if (score > 0) {
        items.push({
          kind: 'lesson',
          category: 'Lesson ' + String(lesson.number).padStart(2, '0'),
          title: lesson.title,
          subtitle: lesson.shortDesc + ' (' + lesson.level + ')',
          score: score,
          run: function () { cmdCtx.openLesson(lesson.id); }
        });
      }

      // Search headings only when user typed >= 2 chars
      if (q.length >= 2) {
        const headings = headingIndexCache[lesson.id];
        if (Array.isArray(headings)) {
          headings.forEach(function (h) {
            const hScore = fuzzyScore(q, h.text);
            if (hScore >= 40) {
              items.push({
                kind: 'heading',
                category: 'Rule §',
                title: h.text,
                subtitle: 'Lesson ' + String(lesson.number).padStart(2, '0') + ': ' + lesson.title,
                score: hScore * 0.92,
                run: function () { cmdCtx.openLessonHeading(lesson.id, h.id); }
              });
            }
          });
        }
      }
    });

    // 3. Irregular Verbs (when query >= 1 char)
    const verbs = (global.IrregularVerbs && Array.isArray(global.IrregularVerbs.VERBS))
      ? global.IrregularVerbs.VERBS
      : [];
    if (q.length >= 1 && verbs.length) {
      verbs.forEach(function (v) {
        const forms = v.v1 + ' — ' + v.v2 + ' — ' + v.v3;
        const score = Math.max(
          fuzzyScore(q, v.v1),
          fuzzyScore(q, v.v2),
          fuzzyScore(q, v.v3),
          fuzzyScore(q, forms) * 0.85
        );
        if (score >= 45) {
          items.push({
            kind: 'verb',
            category: 'Verb ' + (v.group || ''),
            title: forms,
            subtitle: v.example || 'Open in Irregular Verbs Reference',
            score: score * 0.95,
            run: function () {
              if (global.IrregularVerbs) global.IrregularVerbs.open('ref', v.v1);
            }
          });
        }
      });
    }

    items.sort(function (a, b) { return b.score - a.score; });
    return items.slice(0, q ? 28 : 16);
  }

  function renderCommandResults(query) {
    const listEl = document.getElementById('cmd-palette-list');
    if (!listEl) return;

    cmdResults = buildCommandItems(query);
    cmdActiveIndex = 0;

    if (!cmdResults.length) {
      listEl.innerHTML = '<div class="cmd-empty">No matching lessons, grammar sections, or irregular verbs.</div>';
      return;
    }

    listEl.innerHTML = cmdResults.map(function (item, idx) {
      return (
        '<button type="button" class="cmd-item' + (idx === cmdActiveIndex ? ' active' : '') + '" data-cmd-idx="' + idx + '" role="option" aria-selected="' + (idx === cmdActiveIndex) + '">' +
          '<span class="cmd-badge kind-' + escapeHtml(item.kind) + '">' + escapeHtml(item.category) + '</span>' +
          '<span class="cmd-item-main">' +
            '<span class="cmd-item-title">' + escapeHtml(item.title) + '</span>' +
            '<span class="cmd-item-sub">' + escapeHtml(item.subtitle || '') + '</span>' +
          '</span>' +
          '<span class="cmd-enter-hint">↵</span>' +
        '</button>'
      );
    }).join('');
  }

  function updateCommandActiveRow() {
    const listEl = document.getElementById('cmd-palette-list');
    if (!listEl) return;
    const rows = listEl.querySelectorAll('.cmd-item');
    rows.forEach(function (row, idx) {
      const isAct = idx === cmdActiveIndex;
      row.classList.toggle('active', isAct);
      row.setAttribute('aria-selected', String(isAct));
      if (isAct) row.scrollIntoView({ block: 'nearest' });
    });
  }

  function executeCommandAt(idx) {
    const item = cmdResults[idx];
    if (!item) return;
    closeCommandPalette();
    if (typeof item.run === 'function') item.run();
  }

  function openCommandPalette() {
    const modal = document.getElementById('cmd-palette-modal');
    const input = document.getElementById('cmd-palette-input');
    if (!modal || !input) return;
    modal.hidden = false;
    input.value = '';
    renderCommandResults('');
    indexRuleHeadingsLazy();
    setTimeout(function () { input.focus(); }, 20);
  }

  function initCommandPalette(ctx) {
    cmdCtx = ctx;
    const modal = document.getElementById('cmd-palette-modal');
    const input = document.getElementById('cmd-palette-input');
    const listEl = document.getElementById('cmd-palette-list');
    const closeBtn = document.getElementById('cmd-palette-close');

    if (closeBtn) closeBtn.addEventListener('click', closeCommandPalette);
    if (modal) {
      modal.addEventListener('click', function (e) {
        if (e.target === modal) closeCommandPalette();
      });
    }
    if (input) {
      input.addEventListener('input', function () {
        renderCommandResults(input.value);
      });
      input.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          if (cmdResults.length) {
            cmdActiveIndex = (cmdActiveIndex + 1) % cmdResults.length;
            updateCommandActiveRow();
          }
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          if (cmdResults.length) {
            cmdActiveIndex = (cmdActiveIndex - 1 + cmdResults.length) % cmdResults.length;
            updateCommandActiveRow();
          }
        } else if (e.key === 'Enter') {
          e.preventDefault();
          executeCommandAt(cmdActiveIndex);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          closeCommandPalette();
        }
      });
    }
    if (listEl) {
      listEl.addEventListener('click', function (e) {
        const btn = e.target.closest('[data-cmd-idx]');
        if (!btn) return;
        executeCommandAt(Number(btn.getAttribute('data-cmd-idx')));
      });
      listEl.addEventListener('mousemove', function (e) {
        const btn = e.target.closest('[data-cmd-idx]');
        if (!btn) return;
        const idx = Number(btn.getAttribute('data-cmd-idx'));
        if (idx !== cmdActiveIndex) {
          cmdActiveIndex = idx;
          updateCommandActiveRow();
        }
      });
    }
  }

  global.AcademyFeatures = {
    SRS_INTERVALS_DAYS: SRS_INTERVALS_DAYS,
    normalizeMistakeRecord: normalizeMistakeRecord,
    normalizeAllMistakes: normalizeAllMistakes,
    recordMistakeWrong: recordMistakeWrong,
    advanceMistakeSRS: advanceMistakeSRS,
    getDueMistakeIds: getDueMistakeIds,
    getAllMistakeIds: getAllMistakeIds,
    getMistakeCounts: getMistakeCounts,
    formatSrsStatus: formatSrsStatus,
    getWeakestTopics: getWeakestTopics,

    getDateKey: getDateKey,
    recordDailyPractice: recordDailyPractice,
    getTodayCount: getTodayCount,
    getDailyStreak: getDailyStreak,
    buildHeatmapCells: buildHeatmapCells,
    exportBackupJson: exportBackupJson,
    validateAndImportBackup: validateAndImportBackup,

    initStatsModal: initStatsModal,
    openStatsModal: openStatsModal,
    closeStatsModal: closeStatsModal,
    isStatsModalOpen: isStatsModalOpen,

    matchesLevelFilter: matchesLevelFilter,
    renderExamSetupCard: renderExamSetupCard,

    initCommandPalette: initCommandPalette,
    openCommandPalette: openCommandPalette,
    closeCommandPalette: closeCommandPalette,
    isCommandPaletteOpen: isCommandPaletteOpen
  };
})(window);
