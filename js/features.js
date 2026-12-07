/**
 * js/features.js
 * Modular feature engines for English Grammar Academy:
 * - SRS Spaced-Repetition Mistakes & Weakest Topics Radar
 * - Daily Practice Log, 12-Week Activity Heatmap & JSON Progress Backup
 * - Stats / Heatmap / Backup Modal
 * - Customizable Mixed Exam Builder
 * - Global Command Palette (Ctrl+K / Cmd+K)
 * - v9: Lesson-review SRS, haptics, diagnostic scoring, danger zone (reset all progress)
 *
 * ---------------------------------------------------------------------------
 * WIRING NOTES FOR app.js / views.js (ui-shell)
 * ---------------------------------------------------------------------------
 * Stats modal:  AcademyFeatures.initStatsModal(ctx, options)
 *   ctx      — same object as before (getProgress, getFlatLessons, getTotals, setDailyGoal,
 *              setAutoRead, openLesson, drillWeakest, showToast, onBackupImported).
 *              New optional ctx.setHaptics(bool): when present a "Vibration feedback" toggle is
 *              rendered (engine also calls setHapticsEnabled itself).
 *   options  — optional, backward compatible (omit -> no danger zone):
 *              options.onResetAll(): called AFTER the user confirms the browser confirm() dialog
 *              in the red "Reset all progress" button at the bottom of the stats/backup modal.
 *              The modal closes itself first; the app must reset + save progress and re-render.
 *              (ctx.onResetAll is accepted as an alias.)
 *   renderDangerZone(container, onReset) is exported too if a view wants the same block elsewhere.
 *
 * Haptics: call AcademyFeatures.setHapticsEnabled(progress.haptics !== false) after loading
 *   progress and whenever it changes; then haptic('ok' | 'err' | 'tap').
 *
 * Lesson reviews (progress.lessonReviews):
 *   scheduleLessonReview(progress, lessonId)  — when a lesson is fully completed the first time
 *   getDueLessonReviews(progress)             — [lessonId] most overdue first
 *   getLessonReviewSummary(progress)          — { due, dueIds, upcoming, mastered, masteredIds }
 *   recordLessonReviewResult(progress, lessonId, correct, total) — { passed, nextDays, mastered }
 *   All mutate `progress` only; the caller saves.
 *
 * Diagnostic: scoreDiagnostic(results, curriculum, opts?) — opts.isLessonCompleted(lessonId) or
 *   opts.progress improves the "all correct" fallback recommendation.
 *
 * Command palette: initCommandPalette(ctx) — ctx as before; optional ctx.getProgress() adds the
 *   lesson-review due count to the «Повтор уроков» action. Lessons come from ctx.getFlatLessons(),
 *   so all curriculum lessons (34 in v9) are searchable automatically.
 * Command palette navigation actions set location.hash: #dashboard, #courses, #cheatsheet,
 *   #dashboard?start=diagnostic | translate | review  (ui-shell reads the `start` param).
 *   If the hash is already identical a synthetic 'hashchange' event is dispatched.
 * ---------------------------------------------------------------------------
 */
(function (global) {
  'use strict';

  const SRS_INTERVALS_DAYS = [0, 1, 3, 7];
  const LESSON_REVIEW_INTERVALS_DAYS = [3, 7, 14, 30];
  const LESSON_REVIEW_PASS_RATIO = 0.8;
  const LESSON_REVIEW_MASTERED_BOX = 4;
  const MS_PER_DAY = 86400000;
  // Known keys; any other `ega_*` key in localStorage is backed up too (future-proof).
  const BACKUP_KEYS = [
    'ega_progress_v1',
    'ega_irregular_verbs_v1',
    'ega_accent_v1',
    'ega_speech_rate_v1'
  ];
  const BACKUP_KEY_PREFIX = 'ega_';
  const JSON_BACKUP_KEYS = ['ega_progress_v1', 'ega_irregular_verbs_v1'];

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

  function isBackupKey(key) {
    return typeof key === 'string' && (BACKUP_KEYS.indexOf(key) !== -1 || key.indexOf(BACKUP_KEY_PREFIX) === 0);
  }

  function listBackupKeys() {
    const keys = BACKUP_KEYS.slice();
    try {
      const ls = global.localStorage;
      for (let i = 0; i < ls.length; i += 1) {
        const k = ls.key(i);
        if (isBackupKey(k) && keys.indexOf(k) === -1) keys.push(k);
      }
    } catch (_) {
      // storage not iterable
    }
    return keys;
  }

  /**
   * Defensive clean-up of the v9 progress fields inside a progress object (mutates + returns it).
   * Only fields that are present are touched; unknown fields are preserved verbatim.
   */
  function sanitizeProgressExtras(progress) {
    if (!progress || typeof progress !== 'object') return progress;
    if ('lessonReviews' in progress) {
      const out = {};
      const src = progress.lessonReviews;
      if (src && typeof src === 'object' && !Array.isArray(src)) {
        Object.keys(src).forEach(function (lid) {
          const rec = normalizeLessonReview(src[lid]);
          if (rec) out[lid] = rec;
        });
      }
      progress.lessonReviews = out;
    }
    if ('haptics' in progress && typeof progress.haptics !== 'boolean') {
      progress.haptics = progress.haptics !== 'false' && progress.haptics !== 0;
    }
    if ('replayCount' in progress) {
      const out = {};
      const src = progress.replayCount;
      if (src && typeof src === 'object' && !Array.isArray(src)) {
        Object.keys(src).forEach(function (lid) {
          const n = Math.floor(Number(src[lid]));
          if (n > 0) out[lid] = n;
        });
      }
      progress.replayCount = out;
    }
    if ('diagnostic' in progress) {
      const d = progress.diagnostic;
      if (!d || typeof d !== 'object' || typeof d.score !== 'number' || typeof d.total !== 'number') {
        progress.diagnostic = null;
      }
    }
    if ('lastRoute' in progress) {
      const r = progress.lastRoute;
      if (typeof r !== 'string' || r.length > 300 || (r && r.charAt(0) !== '#')) {
        delete progress.lastRoute;
      }
    }
    return progress;
  }

  function exportBackupJson() {
    const storage = {};
    listBackupKeys().forEach(function (k) {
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
      version: 3,
      exportedAt: new Date().toISOString(),
      // Informational: progress fields that round-trip inside ega_progress_v1
      progressFields: ['completed', 'mistakes', 'dailyLog', 'dailyGoal', 'examHistory', 'lessonReviews',
        'haptics', 'replayCount', 'diagnostic', 'lastRoute', 'lastLessonId', 'lastLessonTasks'],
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
    function writeKey(key, value) {
      try {
        global.localStorage.setItem(key, value);
        restoredKeys.push(key);
      } catch (_) {
        // quota / private mode — skip this key
      }
    }

    if (parsed.storage && typeof parsed.storage === 'object') {
      Object.keys(parsed.storage).forEach(function (key) {
        if (!isBackupKey(key)) return;
        const rawVal = parsed.storage[key];
        let obj = null;
        if (typeof rawVal === 'string') {
          if (JSON_BACKUP_KEYS.indexOf(key) === -1) {
            writeKey(key, rawVal);
            return;
          }
          // Validate JSON-encoded keys before saving
          try {
            obj = JSON.parse(rawVal);
          } catch (_) {
            return;
          }
        } else if (rawVal && typeof rawVal === 'object') {
          obj = rawVal;
        } else {
          return;
        }
        if (!obj || typeof obj !== 'object') return;
        if (key === 'ega_progress_v1') sanitizeProgressExtras(obj);
        writeKey(key, JSON.stringify(obj));
      });
    } else if (parsed.completed && typeof parsed.completed === 'object') {
      writeKey('ega_progress_v1', JSON.stringify(sanitizeProgressExtras(parsed)));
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
     2b. LESSON-REVIEW SRS (whole-lesson spaced review: 3d -> 7d -> 14d -> 30d -> mastered)
     ======================================================================== */

  function dateKeyToNoon(key) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ''));
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
  }

  function addDaysKey(baseKey, days) {
    const d = dateKeyToNoon(baseKey) || new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() + days);
    return getDateKey(d);
  }

  function daysBetweenKeys(fromKey, toKey) {
    const a = dateKeyToNoon(fromKey);
    const b = dateKeyToNoon(toKey);
    if (!a || !b) return 0;
    return Math.round((b.getTime() - a.getTime()) / MS_PER_DAY);
  }

  function ensureLessonReviews(progress) {
    if (!progress.lessonReviews || typeof progress.lessonReviews !== 'object' || Array.isArray(progress.lessonReviews)) {
      progress.lessonReviews = {};
    }
    return progress.lessonReviews;
  }

  function normalizeLessonReview(rec) {
    if (!rec || typeof rec !== 'object') return null;
    let box = Math.floor(Number(rec.box));
    if (!(box >= 0)) box = 0;
    if (box > LESSON_REVIEW_MASTERED_BOX) box = LESSON_REVIEW_MASTERED_BOX;
    const due = dateKeyToNoon(rec.due) ? rec.due : getDateKey(new Date());
    return {
      box: box,
      due: due,
      lastScore: typeof rec.lastScore === 'number' && isFinite(rec.lastScore) ? rec.lastScore : null,
      history: Array.isArray(rec.history) ? rec.history.slice(-20) : []
    };
  }

  /**
   * Call when every task of a lesson is completed for the first time.
   * No-op (returns existing record) if a review is already scheduled.
   */
  function scheduleLessonReview(progress, lessonId, todayKey) {
    if (!progress || !lessonId) return null;
    const reviews = ensureLessonReviews(progress);
    if (reviews[lessonId]) return reviews[lessonId];
    const today = todayKey || getDateKey(new Date());
    reviews[lessonId] = {
      box: 0,
      due: addDaysKey(today, LESSON_REVIEW_INTERVALS_DAYS[0]),
      lastScore: null,
      history: []
    };
    return reviews[lessonId];
  }

  /** [lessonId] whose review is due today or earlier, most overdue first. Mastered lessons excluded. */
  function getDueLessonReviews(progress, todayKey) {
    if (!progress || !progress.lessonReviews || typeof progress.lessonReviews !== 'object') return [];
    const today = todayKey || getDateKey(new Date());
    const list = [];
    Object.keys(progress.lessonReviews).forEach(function (lid) {
      const rec = normalizeLessonReview(progress.lessonReviews[lid]);
      if (!rec || rec.box >= LESSON_REVIEW_MASTERED_BOX) return;
      if (rec.due <= today) list.push({ lessonId: lid, due: rec.due });
    });
    list.sort(function (a, b) {
      if (a.due !== b.due) return a.due < b.due ? -1 : 1;
      return a.lessonId < b.lessonId ? -1 : (a.lessonId > b.lessonId ? 1 : 0);
    });
    return list.map(function (x) { return x.lessonId; });
  }

  /**
   * -> { due: number, dueIds: [lessonId], upcoming: [{ lessonId, due, inDays, box }],
   *      mastered: number, masteredIds: [lessonId] }
   */
  function getLessonReviewSummary(progress, todayKey) {
    const today = todayKey || getDateKey(new Date());
    const dueIds = getDueLessonReviews(progress, today);
    const upcoming = [];
    const masteredIds = [];
    const reviews = (progress && progress.lessonReviews && typeof progress.lessonReviews === 'object')
      ? progress.lessonReviews
      : {};
    Object.keys(reviews).forEach(function (lid) {
      const rec = normalizeLessonReview(reviews[lid]);
      if (!rec) return;
      if (rec.box >= LESSON_REVIEW_MASTERED_BOX) {
        masteredIds.push(lid);
      } else if (rec.due > today) {
        upcoming.push({ lessonId: lid, due: rec.due, inDays: daysBetweenKeys(today, rec.due), box: rec.box });
      }
    });
    upcoming.sort(function (a, b) { return a.due < b.due ? -1 : (a.due > b.due ? 1 : 0); });
    return {
      due: dueIds.length,
      dueIds: dueIds,
      upcoming: upcoming,
      mastered: masteredIds.length,
      masteredIds: masteredIds
    };
  }

  /**
   * Pass (correct/total >= 0.8) -> box + 1 (next interval, or mastered at box 4).
   * Fail -> box 0, due tomorrow.
   * -> { passed, nextDays: number|null, mastered, box, due }
   */
  function recordLessonReviewResult(progress, lessonId, correct, total, todayKey) {
    if (!progress || !lessonId) return { passed: false, nextDays: null, mastered: false };
    const reviews = ensureLessonReviews(progress);
    const today = todayKey || getDateKey(new Date());
    const rec = normalizeLessonReview(reviews[lessonId]) || { box: 0, due: today, lastScore: null, history: [] };
    const c = Math.max(0, Number(correct) || 0);
    const t = Math.max(0, Number(total) || 0);
    const ratio = t > 0 ? c / t : 0;
    const passed = t > 0 && ratio >= LESSON_REVIEW_PASS_RATIO;
    let nextDays = null;
    let mastered = false;

    if (passed) {
      rec.box = Math.min(LESSON_REVIEW_MASTERED_BOX, rec.box + 1);
      if (rec.box >= LESSON_REVIEW_MASTERED_BOX) {
        mastered = true;
        rec.due = today;
      } else {
        nextDays = LESSON_REVIEW_INTERVALS_DAYS[rec.box];
        rec.due = addDaysKey(today, nextDays);
      }
    } else {
      rec.box = 0;
      nextDays = 1;
      rec.due = addDaysKey(today, 1);
    }
    rec.lastScore = Math.round(ratio * 100);
    rec.history.push({ date: today, correct: c, total: t, passed: passed });
    rec.history = rec.history.slice(-20);
    reviews[lessonId] = rec;
    return { passed: passed, nextDays: nextDays, mastered: mastered, box: rec.box, due: rec.due };
  }

  /* ========================================================================
     2c. HAPTICS
     ======================================================================== */

  let hapticsEnabled = true;
  const HAPTIC_PATTERNS = { ok: [18], err: [40, 60, 40], tap: [8] };

  function setHapticsEnabled(enabled) {
    hapticsEnabled = enabled !== false;
    return hapticsEnabled;
  }

  function isHapticsEnabled() {
    return hapticsEnabled;
  }

  function haptic(kind) {
    if (!hapticsEnabled) return false;
    const nav = global.navigator;
    if (!nav || typeof nav.vibrate !== 'function') return false;
    const pattern = HAPTIC_PATTERNS[kind] || HAPTIC_PATTERNS.tap;
    try {
      return Boolean(nav.vibrate(pattern));
    } catch (_) {
      return false;
    }
  }

  /* ========================================================================
     2d. PLACEMENT DIAGNOSTIC SCORING
     ======================================================================== */

  function curriculumLessonOrder(curriculum) {
    const ids = [];
    ((curriculum && curriculum.modules) || []).forEach(function (mod) {
      (mod.lessons || []).forEach(function (l) { if (l && l.id) ids.push(l.id); });
    });
    return ids;
  }

  /**
   * results = [{ question, isCorrect }] (question has lessonId + level).
   * opts (optional): { isLessonCompleted(lessonId) -> bool } or { progress }.
   * -> { score, total, percent, byLevel: { A2: {correct,total}, ... }, weakLessonIds, recommendedLessonId }
   */
  function scoreDiagnostic(results, curriculum, opts) {
    const list = Array.isArray(results) ? results : [];
    const order = curriculumLessonOrder(curriculum);
    const rank = {};
    order.forEach(function (id, i) { rank[id] = i; });

    let score = 0;
    const byLevel = {};
    const wrongLessons = {};
    const coveredCorrect = {};
    list.forEach(function (r) {
      const q = (r && r.question) || {};
      const level = q.level || 'Other';
      if (!byLevel[level]) byLevel[level] = { correct: 0, total: 0 };
      byLevel[level].total += 1;
      if (r && r.isCorrect) {
        score += 1;
        byLevel[level].correct += 1;
        if (q.lessonId) coveredCorrect[q.lessonId] = true;
      } else if (q.lessonId) {
        wrongLessons[q.lessonId] = true;
      }
    });

    const weakLessonIds = Object.keys(wrongLessons).sort(function (a, b) {
      const ra = rank[a] === undefined ? 1e6 : rank[a];
      const rb = rank[b] === undefined ? 1e6 : rank[b];
      return ra - rb;
    });

    let recommendedLessonId = null;
    for (let i = 0; i < weakLessonIds.length; i += 1) {
      if (rank[weakLessonIds[i]] !== undefined) {
        recommendedLessonId = weakLessonIds[i];
        break;
      }
    }
    if (!recommendedLessonId) {
      const o = opts || {};
      let isDone = null;
      if (typeof o.isLessonCompleted === 'function') {
        isDone = o.isLessonCompleted;
      } else if (o.progress && typeof o.progress === 'object') {
        const reviews = o.progress.lessonReviews || {};
        isDone = function (lid) { return Boolean(reviews[lid]); };
      }
      if (isDone) {
        recommendedLessonId = order.find(function (lid) { return !isDone(lid); }) || null;
      }
      if (!recommendedLessonId) {
        // No completion info: first lesson the diagnostic did not confirm, else the last lesson
        recommendedLessonId = order.find(function (lid) { return !coveredCorrect[lid]; }) || order[order.length - 1] || null;
      }
    }

    return {
      score: score,
      total: list.length,
      percent: list.length ? Math.round((score / list.length) * 100) : 0,
      byLevel: byLevel,
      weakLessonIds: weakLessonIds,
      recommendedLessonId: recommendedLessonId
    };
  }

  /* ========================================================================
     2e. DANGER ZONE (Reset all progress)
     ======================================================================== */

  const RESET_CONFIRM_TEXT =
    'Reset ALL progress?\n\nThis deletes completed tasks, streaks, activity heatmap, mistakes queue, ' +
    'lesson reviews and diagnostic results on this device. It cannot be undone.\n\n' +
    'Tip: export a JSON backup first.';

  function renderDangerZone(container, onReset) {
    if (!container || typeof onReset !== 'function') return null;
    const section = document.createElement('div');
    section.className = 'stats-section danger-zone';
    section.innerHTML =
      '<div class="danger-zone-text">' +
        '<h3 class="stats-section-title">Danger zone</h3>' +
        '<p class="stats-section-sub">Erase all learning progress on this device. Export a backup first if you might want it back.</p>' +
      '</div>' +
      '<button type="button" class="btn btn-danger-outline" data-danger-reset>Reset all progress</button>';
    const btn = section.querySelector('[data-danger-reset]');
    btn.addEventListener('click', function () {
      const ok = typeof global.confirm === 'function' ? global.confirm(RESET_CONFIRM_TEXT) : false;
      if (!ok) return;
      onReset();
    });
    container.appendChild(section);
    return section;
  }

  /* ========================================================================
     3. STATS, HEATMAP & BACKUP MODAL
     ======================================================================== */

  let statsCtx = null;
  let statsResetHandler = null;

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
    const hapticsOn = progress.haptics !== false;
    const canVibrate = Boolean(global.navigator && typeof global.navigator.vibrate === 'function');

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
        (statsCtx.setHaptics
          ? '<label class="toggle-switch-row">' +
              '<input type="checkbox" id="stats-haptics-toggle"' + (hapticsOn ? ' checked' : '') + '>' +
              '<span class="toggle-switch-slider"></span>' +
              '<span class="toggle-switch-text"><strong>Vibration feedback</strong> — short buzz on right / wrong answers' +
                (canVibrate ? '' : ' (not supported on this device)') + '</span>' +
            '</label>'
          : '') +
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

    const hapticsToggle = body.querySelector('#stats-haptics-toggle');
    if (hapticsToggle) {
      hapticsToggle.addEventListener('change', function () {
        setHapticsEnabled(hapticsToggle.checked);
        if (statsCtx.setHaptics) statsCtx.setHaptics(hapticsToggle.checked);
        haptic('tap');
      });
    }

    if (statsResetHandler) {
      renderDangerZone(body, function () {
        closeStatsModal();
        statsResetHandler();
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

  /**
   * initStatsModal(ctx[, options]) — options.onResetAll enables the danger-zone reset button.
   * Calling without options keeps the pre-v9 behaviour (no reset button in the modal).
   */
  function initStatsModal(ctx, options) {
    statsCtx = ctx || {};
    const opts = options && typeof options === 'object' ? options : {};
    statsResetHandler = typeof opts.onResetAll === 'function'
      ? opts.onResetAll
      : (typeof statsCtx.onResetAll === 'function' ? statsCtx.onResetAll : null);
    if (statsCtx.getProgress) {
      try {
        const p = statsCtx.getProgress();
        if (p) setHapticsEnabled(p.haptics !== false);
      } catch (_) {
        // progress not ready yet
      }
    }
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
    const flatLessons = (cmdCtx.getFlatLessons && cmdCtx.getFlatLessons()) || [];
    // Wait until the curriculum is loaded; retried on the next palette open
    if (!flatLessons.length || !cmdCtx.loadRule) return;
    headingIndexingStarted = true;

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

  /** Navigate via hash; re-fires routing when the hash is already identical. */
  function navigateHash(hash) {
    const target = String(hash || '');
    if (!target) return;
    if (global.location.hash === target) {
      let evt;
      try {
        evt = new HashChangeEvent('hashchange', { oldURL: global.location.href, newURL: global.location.href });
      } catch (_) {
        evt = document.createEvent('Event');
        evt.initEvent('hashchange', false, false);
      }
      global.dispatchEvent(evt);
    } else {
      global.location.hash = target;
    }
  }

  function callCtx(name) {
    const args = Array.prototype.slice.call(arguments, 1);
    if (cmdCtx && typeof cmdCtx[name] === 'function') return cmdCtx[name].apply(null, args);
    return undefined;
  }

  function buildCommandItems(query) {
    if (!cmdCtx) return [];
    const q = String(query || '').trim();
    const items = [];
    const mistakeCounts = cmdCtx.getMistakeCounts ? cmdCtx.getMistakeCounts() : { due: 0, total: 0 };
    let reviewSubtitle = 'Spaced review of finished lessons (3 → 7 → 14 → 30 days)';
    if (cmdCtx.getProgress) {
      try {
        const sum = getLessonReviewSummary(cmdCtx.getProgress());
        reviewSubtitle = sum.due + ' due today · ' + sum.upcoming.length + ' upcoming · ' + sum.mastered + ' mastered';
      } catch (_) {
        // keep default subtitle
      }
    }

    // 1. Quick Actions
    const actions = [
      {
        kind: 'action',
        category: 'Go to',
        title: 'Моё обучение',
        subtitle: 'Dashboard — continue learning, daily goal, streak',
        keywords: 'dashboard home my learning main моё обучение главная',
        run: function () { navigateHash('#dashboard'); }
      },
      {
        kind: 'action',
        category: 'Go to',
        title: 'Курсы',
        subtitle: 'Course catalog — all modules and lessons',
        keywords: 'courses catalog modules lessons курсы каталог',
        run: function () { navigateHash('#courses'); }
      },
      {
        kind: 'action',
        category: 'Go to',
        title: 'Шпаргалка',
        subtitle: 'One-page printable cheat sheet of all formulas',
        keywords: 'cheatsheet cheat sheet summary formulas print шпаргалка',
        run: function () { navigateHash('#cheatsheet'); }
      },
      {
        kind: 'action',
        category: 'Action',
        title: 'Диагностика',
        subtitle: 'Placement test — find your level and starting lesson',
        keywords: 'diagnostic placement test level диагностика тест уровень',
        run: function () { navigateHash('#dashboard?start=diagnostic'); }
      },
      {
        kind: 'action',
        category: 'Action',
        title: 'Перевод RU→EN',
        subtitle: 'Translate Russian sentences into English',
        keywords: 'translate translation russian english перевод ru en',
        run: function () { navigateHash('#dashboard?start=translate'); }
      },
      {
        kind: 'action',
        category: 'Action',
        title: 'Повтор уроков',
        subtitle: reviewSubtitle,
        keywords: 'lesson review spaced repetition revise повтор уроков повторение',
        run: function () { navigateHash('#dashboard?start=review'); }
      },
      {
        kind: 'action',
        category: 'Action',
        title: 'Start Mixed Exam',
        subtitle: 'Customize modules, level, strict mode & timer',
        keywords: 'exam test quiz mixed random',
        run: function () { callCtx('openExamSetup'); }
      },
      {
        kind: 'action',
        category: 'Action',
        title: 'Start Dictation / Listening Mode',
        subtitle: 'Type spoken sentences with 0.75x slow playback',
        keywords: 'dictation listen audio speaking ear',
        run: function () { callCtx('startDictation'); }
      },
      {
        kind: 'action',
        category: 'Action',
        title: 'Review Mistakes (SRS)',
        subtitle: mistakeCounts.due + ' due today · ' + mistakeCounts.total + ' total queued',
        keywords: 'mistakes review srs errors wrong drill',
        run: function () { callCtx('startMistakesReview'); }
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
        run: function () { callCtx('toggleTheory'); }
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
    const flatLessons = (cmdCtx.getFlatLessons && cmdCtx.getFlatLessons()) || [];
    flatLessons.forEach(function (lesson) {
      const lessonLabel = String(lesson.number).padStart(2, '0') + ' ' + lesson.title;
      const score = q
        ? Math.max(
            fuzzyScore(q, lessonLabel) * 1.05,
            fuzzyScore(q, lesson.shortDesc) * 0.85,
            fuzzyScore(q, lesson.id) * 0.8,
            fuzzyScore(q, lesson.moduleTitle) * 0.7,
            fuzzyScore(q, lesson.level) * 0.6
          )
        : 70 - (Number(lesson.number) || 0) * 0.1;

      if (score > 0) {
        items.push({
          kind: 'lesson',
          category: 'Lesson ' + String(lesson.number).padStart(2, '0'),
          title: lesson.title,
          subtitle: (lesson.shortDesc || '') + (lesson.level ? ' (' + lesson.level + ')' : ''),
          score: score,
          run: function () { callCtx('openLesson', lesson.id); }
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
                run: function () { callCtx('openLessonHeading', lesson.id, h.id); }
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

    LESSON_REVIEW_INTERVALS_DAYS: LESSON_REVIEW_INTERVALS_DAYS,
    scheduleLessonReview: scheduleLessonReview,
    getDueLessonReviews: getDueLessonReviews,
    getLessonReviewSummary: getLessonReviewSummary,
    recordLessonReviewResult: recordLessonReviewResult,
    addDaysKey: addDaysKey,

    haptic: haptic,
    setHapticsEnabled: setHapticsEnabled,
    isHapticsEnabled: isHapticsEnabled,

    scoreDiagnostic: scoreDiagnostic,
    renderDangerZone: renderDangerZone,
    sanitizeProgressExtras: sanitizeProgressExtras,

    navigateHash: navigateHash,
    buildCommandItems: buildCommandItems,
    initCommandPalette: initCommandPalette,
    openCommandPalette: openCommandPalette,
    closeCommandPalette: closeCommandPalette,
    isCommandPaletteOpen: isCommandPaletteOpen
  };
})(window);
