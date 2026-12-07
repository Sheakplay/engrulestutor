/**
 * js/views.js
 * Pure render helpers for the non-trainer screens of English Grammar Academy:
 *   - Dashboard «Моё обучение»        (#dashboard)
 *   - Courses catalog «Курсы»          (#courses)
 *   - Course overview + timeline       (#course/<moduleId>)
 *   - Learning map «Карта обучения»    (#roadmap)
 *   - Printable cheat sheet            (#cheatsheet)
 *
 * Views only build HTML. Every interactive element carries either
 *   data-go="#hash"            -> app.js navigates to that route
 *   data-action="name" [data-arg="..."] -> app.js runs the named action
 * so all behaviour/state stays in js/app.js (single delegated click handler).
 *
 * ctx (built by app.js):
 *   curriculum, flatLessons, progress, escapeHtml(str),
 *   lessonStats(lessonId) -> { done, total, available }
 *   moduleStats(moduleId) -> { done, total, available, lessonsDone, lessonsTotal }
 *   totals() -> { completed, total }
 *   resumeLesson() -> lesson meta to continue with
 *   moduleResumeLesson(moduleId) -> lesson meta
 *   reviewInfo(lessonId) -> null | { status: 'due'|'scheduled'|'mastered', days }
 *   dueReviews() -> [lessonId]   upcomingReviews() -> [{ lessonId, days }]
 *   mistakeCounts() -> { due, total }
 *   todayCount(), dailyGoal(), dailyStreak(), heatmapCells(weeks)
 */
(function (global) {
  'use strict';

  /* ------------------------------------------------------------------------
     Small helpers
     ------------------------------------------------------------------------ */

  function esc(ctx, s) {
    return ctx && typeof ctx.escapeHtml === 'function'
      ? ctx.escapeHtml(s)
      : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
          return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
  }

  /** Russian plural: plural(5, ['задание', 'задания', 'заданий']) -> 'заданий' */
  function plural(n, forms) {
    const abs = Math.abs(Number(n) || 0) % 100;
    const n1 = abs % 10;
    if (abs > 10 && abs < 20) return forms[2];
    if (n1 > 1 && n1 < 5) return forms[1];
    if (n1 === 1) return forms[0];
    return forms[2];
  }

  function countLabel(n, forms) {
    return n + ' ' + plural(n, forms);
  }

  const TASK_FORMS = ['задание', 'задания', 'заданий'];
  const LESSON_FORMS = ['урок', 'урока', 'уроков'];
  const DAY_FORMS = ['день', 'дня', 'дней'];

  function pct(done, total) {
    return total > 0 ? Math.round((done / total) * 100) : 0;
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function stripModuleNumber(title) {
    return String(title || '').replace(/^\s*\d+\.\s*/, '');
  }

  function progressBar(p, extraClass) {
    return '<div class="ui-progress' + (extraClass ? ' ' + extraClass : '') + '" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + p + '">' +
      '<div class="ui-progress-fill" style="width:' + p + '%"></div>' +
    '</div>';
  }

  /** SVG progress ring for chapter timeline (done/total). */
  function progressRing(done, total, size) {
    const s = size || 46;
    const r = (s / 2) - 4;
    const c = 2 * Math.PI * r;
    const p = total > 0 ? Math.min(1, done / total) : 0;
    const complete = total > 0 && done >= total;
    return '<svg class="progress-ring' + (complete ? ' is-complete' : '') + '" viewBox="0 0 ' + s + ' ' + s + '" width="' + s + '" height="' + s + '" aria-hidden="true">' +
      '<circle class="ring-track" cx="' + (s / 2) + '" cy="' + (s / 2) + '" r="' + r + '" fill="none" stroke-width="4"/>' +
      '<circle class="ring-fill" cx="' + (s / 2) + '" cy="' + (s / 2) + '" r="' + r + '" fill="none" stroke-width="4" stroke-linecap="round" ' +
        'stroke-dasharray="' + c.toFixed(2) + '" stroke-dashoffset="' + (c * (1 - p)).toFixed(2) + '" transform="rotate(-90 ' + (s / 2) + ' ' + (s / 2) + ')"/>' +
      '<text x="50%" y="50%" text-anchor="middle" dominant-baseline="central" class="ring-text">' +
        (complete ? '✓' : (total > 0 ? done + '/' + total : '—')) +
      '</text>' +
    '</svg>';
  }

  /* ------------------------------------------------------------------------
     Course emblems (inline SVG, one per module)
     ------------------------------------------------------------------------ */

  const EMBLEMS = {
    'present-tenses': {
      color: '#51b848',
      path: '<circle cx="16" cy="16" r="8.5"/><path d="M16 11v5.2l3.4 2"/>'
    },
    'past-tenses': {
      color: '#569cd6',
      path: '<path d="M8.2 12.5A8.5 8.5 0 1 1 7.5 17"/><path d="M7.5 8.5v4.4h4.4"/><path d="M16 11.5v4.8l3 1.8"/>'
    },
    'future-tenses': {
      color: '#f0b429',
      path: '<path d="M7 16h15"/><path d="M17.5 10.5L23 16l-5.5 5.5"/><circle cx="9" cy="16" r="1.6" fill="currentColor"/>'
    },
    'tense-contrasts': {
      color: '#e05252',
      path: '<path d="M16 7.5v17"/><path d="M9 11h14"/><path d="M9 11l-3 6.5h6z"/><path d="M23 11l-3 6.5h6z"/><path d="M12 24.5h8"/>'
    },
    'essential-grammar': {
      color: '#8f7ee8',
      path: '<path d="M7.5 9.5c2.8-1.1 5.6-.8 8.5 1 2.9-1.8 5.7-2.1 8.5-1v13c-2.8-1-5.6-.7-8.5 1-2.9-1.7-5.7-2-8.5-1z"/><path d="M16 10.5v13"/>'
    },
    'patterns-modifiers': {
      color: '#4ec9b0',
      path: '<path d="M8.5 8.5h6v2.2a1.8 1.8 0 1 0 3.2 0V8.5h5.8v6h-2.2a1.8 1.8 0 1 0 0 3.2h2.2v5.8h-15z"/>'
    },
    'speech-habits-wishes': {
      color: '#e889b9',
      path: '<path d="M7.5 9.5h17v10.5H14l-4.5 3.6V20h-2z"/><path d="M11.5 13.5h9M11.5 16.5h6"/>'
    },
    'quantity-linking': {
      color: '#d7a35e',
      path: '<path d="M9 23.5h14"/><path d="M11 23.5v-5h3v5M15.5 23.5v-9h3v9M20 23.5V10.5h3v13" />'
    }
  };
  const FALLBACK_EMBLEMS = ['#51b848', '#569cd6', '#f0b429', '#e05252', '#8f7ee8', '#4ec9b0', '#e889b9', '#d7a35e'];

  function emblem(mod, idx, size) {
    const def = EMBLEMS[mod && mod.id] || {
      color: FALLBACK_EMBLEMS[(idx || 0) % FALLBACK_EMBLEMS.length],
      path: '<circle cx="16" cy="16" r="8"/>'
    };
    const s = size || 44;
    return '<span class="course-emblem" style="--emblem:' + def.color + ';width:' + s + 'px;height:' + s + 'px" aria-hidden="true">' +
      '<svg viewBox="0 0 32 32" width="' + Math.round(s * 0.66) + '" height="' + Math.round(s * 0.66) + '" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' +
        def.path +
      '</svg>' +
    '</span>';
  }

  function brandShield(size) {
    const s = size || 56;
    return '<svg class="hero-shield" viewBox="0 0 32 32" width="' + s + '" height="' + s + '" aria-hidden="true">' +
      '<path d="M16 2.5L4.5 7.2v7.8c0 6.9 4.9 13.3 11.5 14.9 6.6-1.6 11.5-8 11.5-14.9V7.2L16 2.5z" fill="#51b848"/>' +
      '<path d="M10.2 11.4c2-.6 4-.3 5.8.9 1.8-1.2 3.8-1.5 5.8-.9v8.1c-1.9-.6-3.9-.3-5.8.9-1.9-1.2-3.9-1.5-5.8-.9v-8.1z" fill="#1b1b1d"/>' +
      '<path d="M16 12.3v8.1" stroke="#51b848" stroke-width="1.4" stroke-linecap="round"/>' +
    '</svg>';
  }

  function icon(name) {
    const paths = {
      repeat: '<path d="M3 6.5A5 5 0 0 1 12.2 4.6L13.5 6"/><path d="M13.5 2.5V6H10"/><path d="M13 9.5A5 5 0 0 1 3.8 11.4L2.5 10"/><path d="M2.5 13.5V10H6"/>',
      target: '<circle cx="8" cy="8" r="6"/><circle cx="8" cy="8" r="3"/><circle cx="8" cy="8" r="0.8" fill="currentColor"/>',
      translate: '<path d="M2 3.5h6M5 2v1.5M3.2 3.5c.6 2.2 2 3.8 4 4.8M6.8 3.5c-.6 2.4-2.2 4.3-4.6 5.3"/><path d="M8.5 14l3-7.5 3 7.5M9.6 11.5h3.8"/>',
      sheet: '<path d="M4 1.8h5.5L12.5 5v9.2H4z"/><path d="M9.5 1.8V5h3"/><path d="M6 8h4.5M6 10.5h4.5"/>',
      matrix: '<rect x="2" y="2" width="5" height="5" rx="1"/><rect x="9" y="2" width="5" height="5" rx="1"/><rect x="2" y="9" width="5" height="5" rx="1"/><rect x="9" y="9" width="5" height="5" rx="1"/>',
      headphones: '<path d="M2.5 9.5V8a5.5 5.5 0 0 1 11 0v1.5"/><rect x="2" y="9" width="2.6" height="4.5" rx="1"/><rect x="11.4" y="9" width="2.6" height="4.5" rx="1"/>',
      table: '<path d="M2.5 3.5h11v9h-11z"/><path d="M2.5 6.5h11M6.2 6.5v6M9.8 6.5v6"/>',
      alert: '<circle cx="8" cy="8" r="6"/><path d="M8 5v3.5"/><circle cx="8" cy="11.2" r="0.6" fill="currentColor"/>',
      flame: '<path d="M8 14.5c2.8 0 4.5-1.9 4.5-4.4 0-2.7-2-4.2-2.6-6.6-1.3 1-1.6 2.4-1.6 3.4C7.2 6 6.2 4.3 6.4 1.8 4.4 3.3 3.5 6.6 3.5 10.1c0 2.5 1.7 4.4 4.5 4.4z"/>',
      save: '<path d="M2.5 2.5h9l2 2v9h-11z"/><path d="M5 2.5v3.5h5.5V2.5"/><rect x="5" y="9" width="6" height="4.5" rx="0.6"/>',
      phone: '<rect x="4.5" y="1.5" width="7" height="13" rx="1.6"/><path d="M7 12.3h2"/>',
      print: '<path d="M4.5 6V1.8h7V6"/><rect x="2" y="6" width="12" height="5.5" rx="1.2"/><path d="M4.5 9.5h7v4.7h-7z"/>',
      arrow: '<path d="M3.5 8h9M9 4.5L12.5 8 9 11.5"/>',
      clock: '<circle cx="8" cy="8" r="6"/><path d="M8 4.8V8l2.2 1.4"/>',
      check: '<path d="M3 8.5l3.3 3.3L13 4.8"/>',
      play: '<path d="M5 3.2v9.6L12.5 8z"/>',
      lock: '<rect x="3.5" y="7" width="9" height="7" rx="1.5"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/>',
      bolt: '<path d="M9 1.5L3.5 9h4l-1 5.5L12.5 7h-4z"/>'
    };
    return '<svg class="ui-icon" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      (paths[name] || '') + '</svg>';
  }

  function lessonRoute(lesson) {
    return '#trainer/' + encodeURIComponent(lesson.moduleId) + '/' + encodeURIComponent(lesson.id);
  }

  function reviewLabel(info) {
    if (!info) return '';
    if (info.status === 'mastered') return 'Закреплён';
    if (info.status === 'due') return 'Повтор сегодня';
    if (info.days === 1) return 'Повтор завтра';
    return 'Повтор через ' + countLabel(info.days, DAY_FORMS);
  }

  /* ------------------------------------------------------------------------
     Shared catalog tab bar (Курсы / Матрица навыков / Повторение ошибок / Карта)
     ------------------------------------------------------------------------ */

  function catalogTabs(active, ctx) {
    const counts = ctx.mistakeCounts();
    const tabs = [
      { key: 'courses', label: 'Курсы', go: '#courses' },
      { key: 'matrix', label: 'Матрица навыков', go: '#matrix' },
      { key: 'mistakes', label: 'Повторение ошибок', go: '#mistakes', badge: counts.due || 0 },
      { key: 'roadmap', label: 'Карта обучения', go: '#roadmap' }
    ];
    return '<nav class="catalog-tabs" aria-label="Разделы каталога"><div class="catalog-tabs-inner">' +
      tabs.map(function (t) {
        return '<a href="' + t.go + '" class="catalog-tab' + (t.key === active ? ' active' : '') + '"' +
          (t.key === active ? ' aria-current="page"' : '') + '>' +
          esc(ctx, t.label) +
          (t.badge ? '<span class="catalog-tab-badge">' + t.badge + '</span>' : '') +
        '</a>';
      }).join('') +
    '</div></nav>';
  }

  function resumeBlock(ctx) {
    const lesson = ctx.resumeLesson();
    if (!lesson) return '';
    return '<div class="resume-block">' +
      '<span class="resume-block-text">Продолжите проходить интерактивные задания</span>' +
      '<a href="' + lessonRoute(lesson) + '" class="btn btn-primary">Продолжить учиться</a>' +
    '</div>';
  }

  /* ------------------------------------------------------------------------
     1. DASHBOARD «Моё обучение»
     ------------------------------------------------------------------------ */

  function renderDashboard(container, ctx) {
    const totals = ctx.totals();
    const overallPct = pct(totals.completed, totals.total);
    const resume = ctx.resumeLesson();
    const resumeStats = resume ? ctx.lessonStats(resume.id) : null;
    const today = ctx.todayCount();
    const goal = ctx.dailyGoal();
    const streak = ctx.dailyStreak();
    const counts = ctx.mistakeCounts();
    const due = ctx.dueReviews();
    const upcoming = ctx.upcomingReviews();
    const diag = ctx.progress.diagnostic;
    const hapticsOn = ctx.progress.haptics !== false;
    const vibrateSupported = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
    const lessonsTotal = ctx.flatLessons.length;
    let lessonsDone = 0;
    ctx.flatLessons.forEach(function (l) {
      const st = ctx.lessonStats(l.id);
      if (st.total > 0 && st.done >= st.total) lessonsDone += 1;
    });

    // --- Hero card ---
    const heroHtml =
      '<section class="dash-card dash-hero">' +
        '<div class="dash-hero-badge">' + brandShield(58) + '</div>' +
        '<div class="dash-hero-body">' +
          '<div class="dash-hero-kicker">English Grammar Academy · ' + countLabel(lessonsTotal, LESSON_FORMS) + '</div>' +
          '<h2 class="dash-hero-title">' + (totals.completed > 0 ? 'Продолжайте в том же духе!' : 'Начните учиться — всё бесплатно') + '</h2>' +
          '<div class="dash-hero-stats">' +
            '<span><strong>' + totals.completed + '</strong> / ' + (totals.total || '…') + ' ' + plural(totals.total, TASK_FORMS) + '</span>' +
            '<span><strong>' + lessonsDone + '</strong> / ' + lessonsTotal + ' ' + plural(lessonsTotal, LESSON_FORMS) + ' пройдено</span>' +
          '</div>' +
          progressBar(overallPct, 'ui-progress-lg') +
          (resume
            ? '<div class="dash-hero-current">' +
                '<span class="dash-hero-current-label">Текущий урок</span>' +
                '<span class="dash-hero-current-title">' + pad2(resume.number) + '. ' + esc(ctx, resume.title) + '</span>' +
                (resumeStats && resumeStats.total ? '<span class="dash-hero-current-meta">' + resumeStats.done + '/' + resumeStats.total + '</span>' : '') +
              '</div>'
            : '') +
          '<div class="dash-hero-actions">' +
            (resume ? '<a href="' + lessonRoute(resume) + '" class="btn btn-primary btn-lg">Продолжить учиться ' + icon('arrow') + '</a>' : '') +
            '<a href="#courses" class="btn btn-secondary btn-lg">Все курсы</a>' +
          '</div>' +
        '</div>' +
      '</section>';

    // --- Feature cards ---
    let reviewCard;
    if (due.length) {
      const first = ctx.flatLessons.find(function (l) { return l.id === due[0]; });
      reviewCard =
        '<section class="dash-card feature-card feature-card-amber">' +
          '<div class="feature-card-head">' + icon('repeat') + '<h3>Повтор уроков</h3><span class="feature-card-count">' + due.length + '</span></div>' +
          '<p>' + countLabel(due.length, LESSON_FORMS) + ' ' + plural(due.length, ['ждёт', 'ждут', 'ждут']) + ' повторения сегодня.' +
            (first ? ' Начнём с «' + esc(ctx, first.title) + '».' : '') + '</p>' +
          '<div class="feature-card-actions"><button type="button" class="btn btn-primary btn-compact" data-action="review" data-arg="' + esc(ctx, due[0]) + '">Повторить</button></div>' +
        '</section>';
    } else {
      const next = upcoming[0];
      const nextLesson = next ? ctx.flatLessons.find(function (l) { return l.id === next.lessonId; }) : null;
      reviewCard =
        '<section class="dash-card feature-card">' +
          '<div class="feature-card-head">' + icon('repeat') + '<h3>Повтор уроков</h3></div>' +
          '<p>' + (nextLesson
            ? 'Сегодня повторять нечего. Следующий: «' + esc(ctx, nextLesson.title) + '» — ' + (next.days <= 1 ? 'завтра' : 'через ' + countLabel(next.days, DAY_FORMS)) + '.'
            : 'Пройдите урок полностью — он попадёт в интервальный повтор через 3 дня (3 → 7 → 14 → 30 дн.).') + '</p>' +
          '<div class="feature-card-actions"><button type="button" class="btn btn-secondary btn-compact" disabled>Повторить</button></div>' +
        '</section>';
    }

    let diagCard;
    if (diag && typeof diag.score === 'number') {
      const rec = diag.recommendedLessonId ? ctx.flatLessons.find(function (l) { return l.id === diag.recommendedLessonId; }) : null;
      diagCard =
        '<section class="dash-card feature-card">' +
          '<div class="feature-card-head">' + icon('target') + '<h3>Диагностика уровня</h3><span class="feature-card-count">' + diag.score + '/' + (diag.total || '?') + '</span></div>' +
          '<p>' + (rec ? 'Рекомендуем начать с урока ' + pad2(rec.number) + ': «' + esc(ctx, rec.title) + '».' : 'Результат сохранён.') + '</p>' +
          '<div class="feature-card-actions">' +
            (rec ? '<a href="' + lessonRoute(rec) + '" class="btn btn-primary btn-compact">К уроку</a>' : '') +
            '<a href="#diagnostic" class="btn btn-ghost btn-compact">Пройти заново</a>' +
          '</div>' +
        '</section>';
    } else {
      diagCard =
        '<section class="dash-card feature-card">' +
          '<div class="feature-card-head">' + icon('target') + '<h3>Диагностика уровня</h3></div>' +
          '<p>24 вопроса A2–B2 по всем модулям — узнайте свой уровень и с какого урока начать.</p>' +
          '<div class="feature-card-actions"><a href="#diagnostic" class="btn btn-primary btn-compact">Пройти тест</a></div>' +
        '</section>';
    }

    const featureCards =
      '<div class="feature-grid">' +
        reviewCard +
        diagCard +
        '<section class="dash-card feature-card">' +
          '<div class="feature-card-head">' + icon('matrix') + '<h3>Матрица навыков</h3></div>' +
          '<p>Смешанные испытания по выбранным модулям, уровню и времени. Строгий режим — без подсказок.</p>' +
          '<div class="feature-card-actions"><a href="#matrix" class="btn btn-outline-green btn-compact">Открыть матрицу</a></div>' +
        '</section>' +
        '<section class="dash-card feature-card">' +
          '<div class="feature-card-head">' + icon('translate') + '<h3>Перевод RU→EN</h3></div>' +
          '<p>10 фраз с русского на английский — тренирует именно те места, где подводит родной язык.</p>' +
          '<div class="feature-card-actions"><a href="#translate" class="btn btn-secondary btn-compact">Начать перевод</a></div>' +
        '</section>' +
        '<section class="dash-card feature-card">' +
          '<div class="feature-card-head">' + icon('sheet') + '<h3>Шпаргалка</h3></div>' +
          '<p>Все формулы на одной странице — удобно повторить перед тестом или распечатать.</p>' +
          '<div class="feature-card-actions"><a href="#cheatsheet" class="btn btn-secondary btn-compact">Открыть</a></div>' +
        '</section>' +
        '<section class="dash-card feature-card">' +
          '<div class="feature-card-head">' + icon('headphones') + '<h3>Аудирование и глаголы</h3></div>' +
          '<p>Диктант по озвученным фразам и тренажёр 122 неправильных глаголов.</p>' +
          '<div class="feature-card-actions">' +
            '<a href="#dictation" class="btn btn-secondary btn-compact">Диктант</a>' +
            '<button type="button" class="btn btn-ghost btn-compact" data-action="verbs">Глаголы</button>' +
          '</div>' +
        '</section>' +
      '</div>';

    // --- Module rows ---
    const moduleRows = (ctx.curriculum.modules || []).map(function (mod, idx) {
      const st = ctx.moduleStats(mod.id);
      const p = pct(st.done, st.total);
      const unavailable = !st.available;
      const resumeL = ctx.moduleResumeLesson(mod.id);
      let btn;
      if (unavailable) {
        btn = '<span class="soon-pill">Скоро</span>';
      } else if (st.done === 0) {
        btn = '<a href="#course/' + encodeURIComponent(mod.id) + '" class="btn btn-secondary btn-compact">Подробнее</a>';
      } else if (st.done < st.total && resumeL) {
        btn = '<a href="' + lessonRoute(resumeL) + '" class="btn btn-primary btn-compact">Продолжить</a>';
      } else {
        btn = '<a href="#course/' + encodeURIComponent(mod.id) + '" class="btn btn-ghost btn-compact">Подробнее</a>';
      }
      return '<div class="module-row' + (unavailable ? ' is-soon' : '') + '">' +
        '<a href="#course/' + encodeURIComponent(mod.id) + '" class="module-row-link">' +
          emblem(mod, idx, 40) +
          '<span class="module-row-info">' +
            '<span class="module-row-title">' + esc(ctx, stripModuleNumber(mod.title)) + '</span>' +
            '<span class="module-row-meta">' + countLabel(st.lessonsTotal, LESSON_FORMS) +
              (st.total ? ' · ' + st.done + '/' + st.total + ' ' + plural(st.total, TASK_FORMS) : '') + '</span>' +
            progressBar(p) +
          '</span>' +
        '</a>' +
        '<span class="module-row-action">' + btn + '</span>' +
      '</div>';
    }).join('');

    // --- Sidebar: goal, streak, heatmap ---
    const goalPct = Math.min(100, pct(today, goal));
    const cells = ctx.heatmapCells(12);
    let heatHtml = '';
    if (cells.length) {
      const cols = [];
      for (let w = 0; w < Math.ceil(cells.length / 7); w += 1) {
        cols.push('<div class="heatmap-col">' + cells.slice(w * 7, w * 7 + 7).map(function (c) {
          return '<span class="heatmap-cell lvl-' + c.level + (c.isToday ? ' is-today' : '') + '" title="' + esc(ctx, c.date + ': ' + c.count) + '"></span>';
        }).join('') + '</div>');
      }
      heatHtml = '<div class="heatmap-grid dash-heatmap">' + cols.join('') + '</div>';
    }

    const sidebar =
      '<aside class="dash-side">' +
        '<section class="dash-card side-card">' +
          '<div class="side-card-head"><h3>Цель на сегодня</h3><span class="side-card-meta">' + today + ' / ' + goal + '</span></div>' +
          progressBar(goalPct, goalPct >= 100 ? 'is-done' : '') +
          '<div class="streak-row">' +
            '<span class="streak-flame' + (streak > 0 ? ' is-on' : '') + '">' + icon('flame') + '</span>' +
            '<span><strong>' + countLabel(streak, DAY_FORMS) + '</strong> подряд</span>' +
            '<span class="streak-best">рекорд серии: ' + (ctx.progress.bestStreak || 0) + '</span>' +
          '</div>' +
          '<div class="side-card-sub">Активность за 12 недель</div>' +
          heatHtml +
        '</section>' +
        '<section class="dash-card side-card">' +
          '<div class="side-card-head"><h3>Ошибки и слабые темы</h3>' +
            '<span class="side-card-meta' + (counts.due ? ' is-alert' : '') + '">' + counts.due + ' к повтору</span></div>' +
          '<p class="side-card-text">' + (counts.total
            ? 'Всего в очереди: ' + counts.total + '. Интервалы 0 → 1 → 3 → 7 дн., затем «Освоено».'
            : 'Ошибок пока нет. Неверные ответы автоматически попадут сюда.') + '</p>' +
          '<a href="#mistakes" class="btn ' + (counts.due ? 'btn-primary' : 'btn-secondary') + ' btn-compact btn-block">Повторить ошибки</a>' +
        '</section>' +
        '<section class="dash-card side-card">' +
          '<div class="side-card-head"><h3>Настройки и резервная копия</h3></div>' +
          '<label class="switch-row">' +
            '<span class="switch-label">' + icon('phone') + ' Вибрация' + (vibrateSupported ? '' : ' <small>(не поддерживается)</small>') + '</span>' +
            '<input type="checkbox" class="switch-input" data-action="haptics"' + (hapticsOn ? ' checked' : '') + '>' +
            '<span class="switch-ui" aria-hidden="true"></span>' +
          '</label>' +
          '<div class="lang-row">' +
            '<span class="switch-label">Язык теории</span>' +
            '<span class="seg-switch">' +
              '<button type="button" class="seg-btn' + (ctx.progress.theoryLang !== 'ru' ? ' active' : '') + '" data-action="theory-lang" data-arg="en">EN</button>' +
              '<button type="button" class="seg-btn' + (ctx.progress.theoryLang === 'ru' ? ' active' : '') + '" data-action="theory-lang" data-arg="ru">RU</button>' +
            '</span>' +
          '</div>' +
          '<button type="button" class="btn btn-secondary btn-compact btn-block" data-action="stats">' + icon('save') + ' Статистика и резервная копия (JSON)</button>' +
        '</section>' +
      '</aside>';

    container.innerHTML =
      '<div class="app-page dashboard-page">' +
        '<header class="page-head">' +
          '<h1 class="page-title">Моё обучение</h1>' +
          '<div class="daily-meter" title="Решено сегодня / дневная цель">' +
            '<span class="daily-meter-label">' + icon('clock') + ' Сегодня</span>' +
            '<span class="daily-meter-bar">' + progressBar(goalPct, goalPct >= 100 ? 'is-done' : '') + '</span>' +
            '<span class="daily-meter-val">' + today + '/' + goal + '</span>' +
          '</div>' +
        '</header>' +
        '<div class="dash-grid">' +
          '<div class="dash-main">' +
            heroHtml +
            featureCards +
            '<section class="dash-card module-list-card">' +
              '<div class="side-card-head"><h3>Курсы</h3><a href="#courses" class="text-link">Каталог →</a></div>' +
              '<div class="module-list">' + moduleRows + '</div>' +
            '</section>' +
          '</div>' +
          sidebar +
        '</div>' +
      '</div>';
  }

  /* ------------------------------------------------------------------------
     2. COURSES CATALOG «Курсы»
     ------------------------------------------------------------------------ */

  function renderCourses(container, ctx) {
    const cards = (ctx.curriculum.modules || []).map(function (mod, idx) {
      const st = ctx.moduleStats(mod.id);
      const p = pct(st.done, st.total);
      const resumeL = ctx.moduleResumeLesson(mod.id);
      let btn;
      if (!st.available) {
        btn = '<span class="soon-pill">Скоро</span>';
      } else if (st.done === 0) {
        btn = resumeL ? '<a href="' + lessonRoute(resumeL) + '" class="btn btn-primary btn-pill">Начать курс</a>' : '';
      } else if (st.done < st.total) {
        btn = resumeL ? '<a href="' + lessonRoute(resumeL) + '" class="btn btn-primary btn-pill">Продолжить</a>' : '';
      } else {
        btn = '<a href="#course/' + encodeURIComponent(mod.id) + '" class="btn btn-outline-green btn-pill">Пройти ещё раз</a>';
      }
      return '<article class="course-card' + (st.available ? '' : ' is-soon') + '">' +
        '<a href="#course/' + encodeURIComponent(mod.id) + '" class="course-card-link">' +
          '<div class="course-card-top">' + emblem(mod, idx, 48) +
            '<span class="course-card-num">Модуль ' + (idx + 1) + '</span>' +
          '</div>' +
          '<h3 class="course-card-title">' + esc(ctx, stripModuleNumber(mod.title)) + '</h3>' +
          '<p class="course-card-desc">' + esc(ctx, mod.description || '') + '</p>' +
        '</a>' +
        '<div class="course-card-foot">' +
          '<div class="course-card-count"><strong>' + (st.total ? countLabel(st.total, TASK_FORMS) : countLabel(st.lessonsTotal, LESSON_FORMS)) + '</strong>' +
            (st.total ? '<span>' + p + '%</span>' : '') + '</div>' +
          progressBar(p) +
          '<div class="course-card-actions">' + btn + '</div>' +
        '</div>' +
      '</article>';
    }).join('');

    container.innerHTML =
      catalogTabs('courses', ctx) +
      '<div class="app-page catalog-page">' +
        '<header class="catalog-head">' +
          '<div>' +
            '<nav class="breadcrumb" aria-label="Хлебные крошки"><a href="#dashboard">Главная</a><span>/</span></nav>' +
            '<h1 class="page-title">Курсы</h1>' +
          '</div>' +
          resumeBlock(ctx) +
        '</header>' +
        '<div class="course-grid">' + cards + '</div>' +
      '</div>';
  }

  /* ------------------------------------------------------------------------
     3. COURSE OVERVIEW + VERTICAL LESSON TIMELINE
     ------------------------------------------------------------------------ */

  function renderCourse(container, ctx, moduleId) {
    const mods = ctx.curriculum.modules || [];
    const modIdx = mods.findIndex(function (m) { return m.id === moduleId; });
    const mod = mods[modIdx];
    if (!mod) {
      container.innerHTML =
        '<div class="app-page"><div class="summary-card error-card"><h2>Курс не найден</h2>' +
        '<p>Такого курса нет в программе.</p><a href="#courses" class="btn btn-primary">К списку курсов</a></div></div>';
      return;
    }

    const st = ctx.moduleStats(mod.id);
    const lessons = ctx.flatLessons.filter(function (l) { return l.moduleId === mod.id; });
    const resumeL = ctx.moduleResumeLesson(mod.id);
    const minutes = lessons.length * 15;
    const ctaLabel = st.done === 0 ? 'Начать обучение' : (st.done < st.total ? 'Продолжить обучение' : 'Пройти ещё раз');

    const hero =
      '<section class="course-hero">' +
        '<div class="course-hero-inner">' +
          '<div class="course-hero-rail">' +
            emblem(mod, modIdx, 64) +
            '<div class="course-hero-rail-stat"><strong>' + lessons.length + '</strong><span>' + plural(lessons.length, LESSON_FORMS) + '</span></div>' +
            '<div class="course-hero-rail-stat"><strong>' + (st.total || '—') + '</strong><span>' + plural(st.total, TASK_FORMS) + '</span></div>' +
          '</div>' +
          '<div class="course-hero-main">' +
            '<nav class="breadcrumb breadcrumb-light" aria-label="Хлебные крошки">' +
              '<a href="#dashboard">Главная</a><span>/</span><a href="#courses">Курсы</a><span>/</span><span>' + esc(ctx, stripModuleNumber(mod.title)) + '</span>' +
            '</nav>' +
            '<h1 class="course-hero-title">' + esc(ctx, stripModuleNumber(mod.title)) + '</h1>' +
            '<div class="course-hero-meta">' + icon('clock') + ' ~' + minutes + ' мин · теория + практика · ' + pct(st.done, st.total) + '% выполнено</div>' +
            '<p class="course-hero-desc">' + esc(ctx, mod.description || '') + '</p>' +
            (st.available && resumeL
              ? (st.done >= st.total && st.total > 0
                  ? '<button type="button" class="btn btn-primary btn-lg" data-action="replay" data-arg="' + esc(ctx, lessons[0].id) + '">' + ctaLabel + '</button>'
                  : '<a href="' + lessonRoute(resumeL) + '" class="btn btn-primary btn-lg">' + ctaLabel + ' ' + icon('arrow') + '</a>')
              : '<span class="soon-pill soon-pill-lg">Скоро — задания готовятся</span>') +
          '</div>' +
          '<aside class="course-hero-side">' +
            '<div class="challenge-panel">' +
              '<div class="challenge-panel-head">' + icon('bolt') + '<span>Режим испытаний</span><span class="free-pill">бесплатно</span></div>' +
              '<p>Вариативная практика: 15 случайных заданий из всех уроков курса в перемешанном порядке. Ответ засчитывается с первой попытки.</p>' +
              '<button type="button" class="btn btn-indigo btn-block" data-action="module-exam" data-arg="' + esc(ctx, mod.id) + '"' + (st.available ? '' : ' disabled') + '>Начать испытание</button>' +
            '</div>' +
          '</aside>' +
        '</div>' +
      '</section>';

    const rows = lessons.map(function (lesson, i) {
      const ls = ctx.lessonStats(lesson.id);
      const complete = ls.total > 0 && ls.done >= ls.total;
      const started = ls.done > 0;
      const info = ctx.reviewInfo(lesson.id);
      const status = !ls.available
        ? '<span class="soon-pill">Скоро</span>'
        : (complete
            ? '<span class="status-chip status-done">' + icon('check') + ' Пройден</span>'
            : (started ? '<span class="status-chip status-progress">В процессе</span>' : ''));
      const reviewChip = info
        ? '<span class="status-chip ' + (info.status === 'due' ? 'status-due' : (info.status === 'mastered' ? 'status-mastered' : 'status-scheduled')) + '">' + icon('repeat') + ' ' + esc(ctx, reviewLabel(info)) + '</span>'
        : '';

      let actions = '';
      if (ls.available) {
        if (info && info.status === 'due') {
          actions += '<button type="button" class="btn btn-amber btn-compact" data-action="review" data-arg="' + esc(ctx, lesson.id) + '">Повторить</button>';
        }
        if (complete) {
          actions += '<button type="button" class="btn btn-ghost btn-compact" data-action="replay" data-arg="' + esc(ctx, lesson.id) + '">Пройти ещё раз</button>';
        } else {
          actions += '<a href="' + lessonRoute(lesson) + '" class="btn ' + (started ? 'btn-primary' : 'btn-secondary') + ' btn-compact">' + (started ? 'Продолжить' : 'Начать') + '</a>';
        }
      }

      return '<li class="timeline-row' + (complete ? ' is-complete' : '') + (started && !complete ? ' is-started' : '') + '">' +
        '<div class="timeline-axis">' +
          '<span class="timeline-seg timeline-seg-top' + (i === 0 ? ' is-hidden' : '') + '"></span>' +
          '<a href="' + lessonRoute(lesson) + '" class="timeline-ring" title="' + esc(ctx, lesson.title) + '">' + progressRing(ls.done, ls.total, 48) + '</a>' +
          '<span class="timeline-seg timeline-seg-bottom' + (i === lessons.length - 1 ? ' is-hidden' : '') + '"></span>' +
        '</div>' +
        '<div class="timeline-card">' +
          '<div class="timeline-card-main">' +
            '<div class="timeline-kicker">Урок ' + pad2(lesson.number) + ' · ' + esc(ctx, lesson.level || '') + ' · ~15 мин</div>' +
            '<a href="' + lessonRoute(lesson) + '" class="timeline-title">' + esc(ctx, lesson.title) + '</a>' +
            '<p class="timeline-desc">' + esc(ctx, lesson.shortDesc || '') + '</p>' +
            '<div class="timeline-chips">' + status + reviewChip + '</div>' +
          '</div>' +
          '<div class="timeline-card-side">' +
            '<span class="timeline-count">' + (ls.total ? countLabel(ls.total, TASK_FORMS) : '') + '</span>' +
            '<div class="timeline-actions">' + actions + '</div>' +
          '</div>' +
        '</div>' +
      '</li>';
    }).join('');

    container.innerHTML =
      hero +
      '<div class="app-page course-page">' +
        '<h2 class="section-title">Уроки курса</h2>' +
        '<ol class="lesson-timeline">' + rows + '</ol>' +
        '<div class="course-page-foot"><a href="#courses" class="btn btn-ghost">← Все курсы</a></div>' +
      '</div>';
  }

  /* ------------------------------------------------------------------------
     4. ROADMAP «Карта обучения»
     ------------------------------------------------------------------------ */

  function renderRoadmap(container, ctx) {
    const modulesHtml = (ctx.curriculum.modules || []).map(function (mod, idx) {
      const st = ctx.moduleStats(mod.id);
      const lessons = ctx.flatLessons.filter(function (l) { return l.moduleId === mod.id; });
      const nodes = lessons.map(function (lesson) {
        const ls = ctx.lessonStats(lesson.id);
        const info = ctx.reviewInfo(lesson.id);
        let cls = 'is-pending';
        if (!ls.available) cls = 'is-soon';
        else if (ls.total > 0 && ls.done >= ls.total) cls = 'is-complete';
        else if (ls.done > 0) cls = 'is-started';
        if (info && info.status === 'due') cls += ' is-due';
        const tip = pad2(lesson.number) + '. ' + lesson.title + (ls.total ? ' — ' + ls.done + '/' + ls.total : '') + (info ? ' · ' + reviewLabel(info) : '');
        return '<a href="' + lessonRoute(lesson) + '" class="map-node ' + cls + '" title="' + esc(ctx, tip) + '">' +
          '<span class="map-node-dot">' + pad2(lesson.number) + '</span>' +
          '<span class="map-node-label">' + esc(ctx, lesson.title) + '</span>' +
        '</a>';
      }).join('<span class="map-link" aria-hidden="true"></span>');
      return '<section class="map-module">' +
        '<a href="#course/' + encodeURIComponent(mod.id) + '" class="map-module-head">' +
          emblem(mod, idx, 34) +
          '<span class="map-module-title">' + esc(ctx, stripModuleNumber(mod.title)) + '</span>' +
          '<span class="map-module-meta">' + (st.total ? pct(st.done, st.total) + '%' : 'Скоро') + '</span>' +
        '</a>' +
        '<div class="map-track">' + nodes + '</div>' +
      '</section>';
    }).join('');

    container.innerHTML =
      catalogTabs('roadmap', ctx) +
      '<div class="app-page roadmap-page">' +
        '<header class="catalog-head">' +
          '<div>' +
            '<nav class="breadcrumb" aria-label="Хлебные крошки"><a href="#dashboard">Главная</a><span>/</span><a href="#courses">Курсы</a><span>/</span></nav>' +
            '<h1 class="page-title">Карта обучения</h1>' +
          '</div>' +
          '<div class="map-legend">' +
            '<span><i class="legend-dot is-complete"></i>пройден</span>' +
            '<span><i class="legend-dot is-started"></i>в процессе</span>' +
            '<span><i class="legend-dot is-due"></i>повтор сегодня</span>' +
            '<span><i class="legend-dot is-pending"></i>не начат</span>' +
          '</div>' +
        '</header>' +
        '<div class="map-modules">' + modulesHtml + '</div>' +
      '</div>';
  }

  /* ------------------------------------------------------------------------
     5. CHEAT SHEET
     state: { status: 'loading' | 'ok' | 'missing', html, lang }
     ------------------------------------------------------------------------ */

  function renderCheatsheet(container, ctx, state) {
    const s = state || { status: 'loading' };
    let body;
    if (s.status === 'ok') {
      body = '<article class="cheatsheet-body">' + s.html + '</article>';
    } else if (s.status === 'missing') {
      body = '<div class="summary-card"><h2>Скоро</h2><p>Шпаргалка ещё готовится. Загляните позже — а пока теория доступна в каждом уроке.</p>' +
        '<a href="#courses" class="btn btn-primary">К курсам</a></div>';
    } else {
      body = '<div class="loading-state">Загрузка шпаргалки…</div>';
    }
    container.innerHTML =
      '<div class="app-page cheatsheet-page">' +
        '<header class="catalog-head no-print">' +
          '<div>' +
            '<nav class="breadcrumb" aria-label="Хлебные крошки"><a href="#dashboard">Главная</a><span>/</span></nav>' +
            '<h1 class="page-title">Шпаргалка</h1>' +
          '</div>' +
          '<div class="cheatsheet-tools">' +
            '<span class="seg-switch">' +
              '<button type="button" class="seg-btn' + (s.lang !== 'ru' ? ' active' : '') + '" data-action="cheatsheet-lang" data-arg="en">EN</button>' +
              '<button type="button" class="seg-btn' + (s.lang === 'ru' ? ' active' : '') + '" data-action="cheatsheet-lang" data-arg="ru">RU</button>' +
            '</span>' +
            '<button type="button" class="btn btn-primary btn-compact" data-action="print"' + (s.status === 'ok' ? '' : ' disabled') + '>' + icon('print') + ' Печать</button>' +
          '</div>' +
        '</header>' +
        body +
      '</div>';
  }

  global.AcademyViews = {
    plural: plural,
    countLabel: countLabel,
    renderDashboard: renderDashboard,
    renderCourses: renderCourses,
    renderCourse: renderCourse,
    renderRoadmap: renderRoadmap,
    renderCheatsheet: renderCheatsheet
  };
})(window);
