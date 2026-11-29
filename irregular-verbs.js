/**
 * js/irregular-verbs.js
 * Searchable reference table of 115 essential English irregular verbs (V1 / V2 / V3)
 * with pattern grouping (AAA / ABB / ABC / ABA) and click-to-pronounce TTS.
 */
(function (global) {
  'use strict';

  const VERBS = [
    { v1: 'arise', v2: 'arose', v3: 'arisen', group: 'ABC', example: 'A sudden problem arose during the meeting.' },
    { v1: 'awake', v2: 'awoke', v3: 'awoken', group: 'ABC', example: 'She awoke early to catch the first train.' },
    { v1: 'be', v2: 'was / were', v3: 'been', group: 'ABC', example: 'They have been close friends since college.' },
    { v1: 'bear', v2: 'bore', v3: 'borne', group: 'ABC', example: 'He bore the heavy responsibility calmly.' },
    { v1: 'beat', v2: 'beat', v3: 'beaten', group: 'ABC', example: 'Our team has beaten the champions twice.' },
    { v1: 'become', v2: 'became', v3: 'become', group: 'ABA', example: 'She became a senior architect last year.' },
    { v1: 'begin', v2: 'began', v3: 'begun', group: 'ABC', example: 'The conference has already begun.' },
    { v1: 'bend', v2: 'bent', v3: 'bent', group: 'ABB', example: 'The wind bent the tall pine trees.' },
    { v1: 'bet', v2: 'bet', v3: 'bet', group: 'AAA', example: 'He bet ten dollars on the outcome.' },
    { v1: 'bite', v2: 'bit', v3: 'bitten', group: 'ABC', example: 'I was bitten by a mosquito last night.' },
    { v1: 'bleed', v2: 'bled', v3: 'bled', group: 'ABB', example: 'His knee bled slightly after the fall.' },
    { v1: 'blow', v2: 'blew', v3: 'blown', group: 'ABC', example: 'The storm blew down several fences.' },
    { v1: 'break', v2: 'broke', v3: 'broken', group: 'ABC', example: 'Someone has broken the kitchen window.' },
    { v1: 'bring', v2: 'brought', v3: 'brought', group: 'ABB', example: 'She brought homemade cookies for everyone.' },
    { v1: 'broadcast', v2: 'broadcast', v3: 'broadcast', group: 'AAA', example: 'The match was broadcast live worldwide.' },
    { v1: 'build', v2: 'built', v3: 'built', group: 'ABB', example: 'They built that stone bridge in 1890.' },
    { v1: 'burn', v2: 'burnt / burned', v3: 'burnt / burned', group: 'ABB', example: 'I accidentally burnt the toast.' },
    { v1: 'burst', v2: 'burst', v3: 'burst', group: 'AAA', example: 'The pipe burst during the winter freeze.' },
    { v1: 'buy', v2: 'bought', v3: 'bought', group: 'ABB', example: 'We bought tickets two months in advance.' },
    { v1: 'catch', v2: 'caught', v3: 'caught', group: 'ABB', example: 'She caught the last flight to London.' },
    { v1: 'choose', v2: 'chose', v3: 'chosen', group: 'ABC', example: 'They have chosen a quieter neighborhood.' },
    { v1: 'come', v2: 'came', v3: 'come', group: 'ABA', example: 'Has the package come yet?' },
    { v1: 'cost', v2: 'cost', v3: 'cost', group: 'AAA', example: 'The repair cost far less than we expected.' },
    { v1: 'creep', v2: 'crept', v3: 'crept', group: 'ABB', example: 'Fog crept slowly across the valley.' },
    { v1: 'cut', v2: 'cut', v3: 'cut', group: 'AAA', example: 'The company cut its expenses by 15%.' },
    { v1: 'deal', v2: 'dealt', v3: 'dealt', group: 'ABB', example: 'She dealt with the complaint professionally.' },
    { v1: 'dig', v2: 'dug', v3: 'dug', group: 'ABB', example: 'The workers dug a deep trench along the road.' },
    { v1: 'do', v2: 'did', v3: 'done', group: 'ABC', example: 'Have you done all your assignments?' },
    { v1: 'draw', v2: 'drew', v3: 'drawn', group: 'ABC', example: 'He drew a quick map on a napkin.' },
    { v1: 'dream', v2: 'dreamt / dreamed', v3: 'dreamt / dreamed', group: 'ABB', example: 'I dreamed about living near the ocean.' },
    { v1: 'drink', v2: 'drank', v3: 'drunk', group: 'ABC', example: 'Who has drunk all the orange juice?' },
    { v1: 'drive', v2: 'drove', v3: 'driven', group: 'ABC', example: 'We drove along the coast for six hours.' },
    { v1: 'eat', v2: 'ate', v3: 'eaten', group: 'ABC', example: 'Have you ever eaten Thai street food?' },
    { v1: 'fall', v2: 'fell', v3: 'fallen', group: 'ABC', example: 'Temperatures have fallen sharply tonight.' },
    { v1: 'feed', v2: 'fed', v3: 'fed', group: 'ABB', example: 'Did you remember to feed the cat? Yes, I fed him.' },
    { v1: 'feel', v2: 'felt', v3: 'felt', group: 'ABB', example: 'I felt much better after a short walk.' },
    { v1: 'fight', v2: 'fought', v3: 'fought', group: 'ABB', example: 'They fought hard to protect the park.' },
    { v1: 'find', v2: 'found', v3: 'found', group: 'ABB', example: 'She finally found her keys under the sofa.' },
    { v1: 'flee', v2: 'fled', v3: 'fled', group: 'ABB', example: 'The birds fled as soon as thunder roared.' },
    { v1: 'fly', v2: 'flew', v3: 'flown', group: 'ABC', example: 'He has never flown in a helicopter.' },
    { v1: 'forbid', v2: 'forbade', v3: 'forbidden', group: 'ABC', example: 'Photography is strictly forbidden inside the gallery.' },
    { v1: 'forget', v2: 'forgot', v3: 'forgotten', group: 'ABC', example: 'I have completely forgotten his password.' },
    { v1: 'forgive', v2: 'forgave', v3: 'forgiven', group: 'ABC', example: 'She forgave him for missing the dinner.' },
    { v1: 'freeze', v2: 'froze', v3: 'frozen', group: 'ABC', example: 'The lake froze solid overnight.' },
    { v1: 'get', v2: 'got', v3: 'got / gotten', group: 'ABB', example: 'He got a promotion after two years.' },
    { v1: 'give', v2: 'gave', v3: 'given', group: 'ABC', example: 'They gave us a warm welcome at the station.' },
    { v1: 'go', v2: 'went', v3: 'gone', group: 'ABC', example: 'Where has everyone gone?' },
    { v1: 'grow', v2: 'grew', v3: 'grown', group: 'ABC', example: 'The startup has grown rapidly since 2023.' },
    { v1: 'hang', v2: 'hung', v3: 'hung', group: 'ABB', example: 'She hung her coat by the front door.' },
    { v1: 'have', v2: 'had', v3: 'had', group: 'ABB', example: 'We had a wonderful dinner downtown.' },
    { v1: 'hear', v2: 'heard', v3: 'heard', group: 'ABB', example: 'Have you heard the latest news?' },
    { v1: 'hide', v2: 'hid', v3: 'hidden', group: 'ABC', example: 'The spare key was hidden behind the flowerpot.' },
    { v1: 'hit', v2: 'hit', v3: 'hit', group: 'AAA', example: 'The ball hit the ceiling and bounced back.' },
    { v1: 'hold', v2: 'held', v3: 'held', group: 'ABB', example: 'The festival is held every August.' },
    { v1: 'hurt', v2: 'hurt', v3: 'hurt', group: 'AAA', example: 'He hurt his ankle while playing basketball.' },
    { v1: 'keep', v2: 'kept', v3: 'kept', group: 'ABB', example: 'She kept every letter he ever wrote.' },
    { v1: 'kneel', v2: 'knelt', v3: 'knelt', group: 'ABB', example: 'He knelt down to tie his shoelace.' },
    { v1: 'know', v2: 'knew', v3: 'known', group: 'ABC', example: 'I have known Maria for over a decade.' },
    { v1: 'lay', v2: 'laid', v3: 'laid', group: 'ABB', example: 'She laid the documents carefully on the desk.' },
    { v1: 'lead', v2: 'led', v3: 'led', group: 'ABB', example: 'His curiosity led to an important discovery.' },
    { v1: 'lean', v2: 'leant / leaned', v3: 'leant / leaned', group: 'ABB', example: 'He leaned against the railing to rest.' },
    { v1: 'learn', v2: 'learnt / learned', v3: 'learnt / learned', group: 'ABB', example: 'I learned a lot from that project.' },
    { v1: 'leave', v2: 'left', v3: 'left', group: 'ABB', example: 'The train had already left when we arrived.' },
    { v1: 'lend', v2: 'lent', v3: 'lent', group: 'ABB', example: 'She lent me her umbrella because it was raining.' },
    { v1: 'let', v2: 'let', v3: 'let', group: 'AAA', example: 'They let us stay until the storm passed.' },
    { v1: 'lie', v2: 'lay', v3: 'lain', group: 'ABC', example: 'He lay on the grass watching the clouds.' },
    { v1: 'light', v2: 'lit', v3: 'lit', group: 'ABB', example: 'We lit candles when the power went out.' },
    { v1: 'lose', v2: 'lost', v3: 'lost', group: 'ABB', example: 'Have you lost your boarding pass?' },
    { v1: 'make', v2: 'made', v3: 'made', group: 'ABB', example: 'She made an insightful suggestion.' },
    { v1: 'mean', v2: 'meant', v3: 'meant', group: 'ABB', example: 'I never meant to interrupt you.' },
    { v1: 'meet', v2: 'met', v3: 'met', group: 'ABB', example: 'Have we met somewhere before?' },
    { v1: 'mistake', v2: 'mistook', v3: 'mistaken', group: 'ABC', example: 'I mistook him for his older brother.' },
    { v1: 'overcome', v2: 'overcame', v3: 'overcome', group: 'ABA', example: 'She overcame her fear of public speaking.' },
    { v1: 'pay', v2: 'paid', v3: 'paid', group: 'ABB', example: 'They have already paid the invoice.' },
    { v1: 'put', v2: 'put', v3: 'put', group: 'AAA', example: 'Where did you put my glasses?' },
    { v1: 'quit', v2: 'quit', v3: 'quit', group: 'AAA', example: 'He quit his job to launch his own studio.' },
    { v1: 'read', v2: 'read', v3: 'read', group: 'AAA', example: 'I have read that novel three times.' },
    { v1: 'ride', v2: 'rode', v3: 'ridden', group: 'ABC', example: 'She rode her bicycle across the city.' },
    { v1: 'ring', v2: 'rang', v3: 'rung', group: 'ABC', example: 'The phone rang just as I stepped out.' },
    { v1: 'rise', v2: 'rose', v3: 'risen', group: 'ABC', example: 'Housing prices have risen dramatically.' },
    { v1: 'run', v2: 'ran', v3: 'run', group: 'ABA', example: 'He ran a marathon in under four hours.' },
    { v1: 'say', v2: 'said', v3: 'said', group: 'ABB', example: 'What did the doctor say about your test?' },
    { v1: 'see', v2: 'saw', v3: 'seen', group: 'ABC', example: 'Have you seen the new documentary yet?' },
    { v1: 'seek', v2: 'sought', v3: 'sought', group: 'ABB', example: 'They sought legal advice before signing.' },
    { v1: 'sell', v2: 'sold', v3: 'sold', group: 'ABB', example: 'The tickets sold out within ten minutes.' },
    { v1: 'send', v2: 'sent', v3: 'sent', group: 'ABB', example: 'I sent you the updated slides this morning.' },
    { v1: 'set', v2: 'set', v3: 'set', group: 'AAA', example: 'She set her alarm for 6:00 a.m.' },
    { v1: 'shake', v2: 'shook', v3: 'shaken', group: 'ABC', example: 'They shook hands and agreed on the terms.' },
    { v1: 'shine', v2: 'shone', v3: 'shone', group: 'ABB', example: 'The sun shone brightly all afternoon.' },
    { v1: 'shoot', v2: 'shot', v3: 'shot', group: 'ABB', example: 'The director shot the entire scene in one take.' },
    { v1: 'show', v2: 'showed', v3: 'shown', group: 'ABC', example: 'Recent studies have shown a clear trend.' },
    { v1: 'shrink', v2: 'shrank', v3: 'shrunk', group: 'ABC', example: 'My wool sweater shrank in the wash.' },
    { v1: 'shut', v2: 'shut', v3: 'shut', group: 'AAA', example: 'Please make sure you shut the front door.' },
    { v1: 'sing', v2: 'sang', v3: 'sung', group: 'ABC', example: 'The choir sang beautifully at the ceremony.' },
    { v1: 'sink', v2: 'sank', v3: 'sunk', group: 'ABC', example: 'The old wooden boat sank near the pier.' },
    { v1: 'sit', v2: 'sat', v3: 'sat', group: 'ABB', example: 'We sat by the fireplace for hours.' },
    { v1: 'sleep', v2: 'slept', v3: 'slept', group: 'ABB', example: 'I barely slept during the overnight flight.' },
    { v1: 'slide', v2: 'slid', v3: 'slid', group: 'ABB', example: 'The car slid slightly on the icy road.' },
    { v1: 'speak', v2: 'spoke', v3: 'spoken', group: 'ABC', example: 'Have you spoken with the manager yet?' },
    { v1: 'spend', v2: 'spent', v3: 'spent', group: 'ABB', example: 'We spent the entire weekend in Lisbon.' },
    { v1: 'spin', v2: 'spun', v3: 'spun', group: 'ABB', example: 'The wheels spun on the wet gravel.' },
    { v1: 'split', v2: 'split', v3: 'split', group: 'AAA', example: 'They split the bill evenly after lunch.' },
    { v1: 'spread', v2: 'spread', v3: 'spread', group: 'AAA', example: 'The news spread quickly across the office.' },
    { v1: 'stand', v2: 'stood', v3: 'stood', group: 'ABB', example: 'The audience stood and applauded.' },
    { v1: 'steal', v2: 'stole', v3: 'stolen', group: 'ABC', example: 'Someone stole his bicycle outside the library.' },
    { v1: 'stick', v2: 'stuck', v3: 'stuck', group: 'ABB', example: 'She stuck a reminder note on her monitor.' },
    { v1: 'strike', v2: 'struck', v3: 'struck', group: 'ABB', example: 'Lightning struck a tree near the cabin.' },
    { v1: 'swear', v2: 'swore', v3: 'sworn', group: 'ABC', example: 'He swore he would never make that mistake again.' },
    { v1: 'sweep', v2: 'swept', v3: 'swept', group: 'ABB', example: 'She swept the autumn leaves off the porch.' },
    { v1: 'swim', v2: 'swam', v3: 'swum', group: 'ABC', example: 'Have you ever swum in the Mediterranean?' },
    { v1: 'take', v2: 'took', v3: 'taken', group: 'ABC', example: 'It took us two hours to reach the summit.' },
    { v1: 'teach', v2: 'taught', v3: 'taught', group: 'ABB', example: 'My grandfather taught me how to play chess.' },
    { v1: 'tear', v2: 'tore', v3: 'torn', group: 'ABC', example: 'He accidentally tore the envelope open.' },
    { v1: 'tell', v2: 'told', v3: 'told', group: 'ABB', example: 'Why didn’t you tell me earlier?' },
    { v1: 'think', v2: 'thought', v3: 'thought', group: 'ABB', example: 'I thought the presentation went really well.' },
    { v1: 'throw', v2: 'threw', v3: 'thrown', group: 'ABC', example: 'She threw the keys across the table.' },
    { v1: 'understand', v2: 'understood', v3: 'understood', group: 'ABB', example: 'Everyone understood the instructions clearly.' },
    { v1: 'wake', v2: 'woke', v3: 'woken', group: 'ABC', example: 'I woke up before my alarm went off.' },
    { v1: 'wear', v2: 'wore', v3: 'worn', group: 'ABC', example: 'He wore a dark navy suit to the interview.' },
    { v1: 'win', v2: 'won', v3: 'won', group: 'ABB', example: 'Our design team won first place.' },
    { v1: 'withdraw', v2: 'withdrew', v3: 'withdrawn', group: 'ABC', example: 'She withdrew cash from the ATM.' },
    { v1: 'write', v2: 'wrote', v3: 'written', group: 'ABC', example: 'He has written three bestselling books.' }
  ];

  const VERBS_STORAGE_KEY = 'ega_irregular_verbs_v1';

  const COMMON_SET = new Set([
    'be', 'become', 'begin', 'break', 'bring', 'build', 'buy', 'catch', 'choose', 'come',
    'cost', 'cut', 'do', 'drink', 'drive', 'eat', 'fall', 'feel', 'find', 'fly',
    'forget', 'get', 'give', 'go', 'grow', 'have', 'hear', 'hold', 'keep', 'know',
    'leave', 'lose', 'make', 'meet', 'pay', 'put', 'read', 'run', 'say', 'see',
    'send', 'sit', 'sleep', 'speak', 'spend', 'stand', 'take', 'teach', 'tell', 'think',
    'understand', 'wake', 'wear', 'win', 'write'
  ]);

  let activeTab = 'ref'; // 'ref' | 'practice'
  let activeGroup = 'all';
  let searchQuery = '';
  let initialized = false;

  // Standalone trainer state
  let verbProgress = loadVerbProgress();
  let sessionCorrect = 0;
  let sessionAttempts = 0;
  let currentVerb = null;
  let currentContextData = null; // { before, after, answer }
  let currentQuizOptions = []; // [{ label, isCorrect }]
  let selectedQuizIdx = null;
  let vpChecked = false;
  let vpHintVisible = false;
  let recentV1s = [];

  function defaultVerbProgress() {
    return {
      mastered: {},
      missed: {},
      streak: 0,
      drillMode: 'forms', // 'forms' | 'context' | 'quiz'
      pool: 'common' // 'common' | 'all' | 'AAA' | 'ABB' | 'ABC' | 'ABA' | 'unmastered'
    };
  }

  function loadVerbProgress() {
    try {
      const raw = global.localStorage.getItem(VERBS_STORAGE_KEY);
      if (!raw) return defaultVerbProgress();
      const parsed = JSON.parse(raw);
      return Object.assign(defaultVerbProgress(), parsed, {
        mastered: parsed.mastered && typeof parsed.mastered === 'object' ? parsed.mastered : {},
        missed: parsed.missed && typeof parsed.missed === 'object' ? parsed.missed : {}
      });
    } catch (_) {
      return defaultVerbProgress();
    }
  }

  function saveVerbProgress() {
    try {
      global.localStorage.setItem(VERBS_STORAGE_KEY, JSON.stringify(verbProgress));
    } catch (_) {
      // Ignore storage errors
    }
  }

  function escapeHtml(str) {
    return global.MarkdownParser ? global.MarkdownParser.escapeHtml(str) : String(str);
  }

  function normalizeForm(str) {
    return String(str || '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .replace(/\s*\/\s*/g, ' / ');
  }

  function getAcceptedForms(fieldStr) {
    const normFull = normalizeForm(fieldStr);
    const parts = fieldStr.split('/').map(normalizeForm).filter(Boolean);
    const set = new Set([normFull]);
    parts.forEach(function (p) { set.add(p); });
    if (parts.length > 1) {
      set.add(parts.join('/'));
      set.add(parts.join(' '));
      set.add(parts.slice().reverse().join(' / '));
      set.add(parts.slice().reverse().join('/'));
    }
    return set;
  }

  function matchesVerbField(userInput, fieldStr) {
    const clean = normalizeForm(userInput);
    if (!clean) return false;
    return getAcceptedForms(fieldStr).has(clean);
  }

  function updateMasteredBadges() {
    const count = Object.keys(verbProgress.mastered).length;
    const pill = document.getElementById('verbs-mastered-pill');
    const stat = document.getElementById('vp-mastered-text');
    const streakEl = document.getElementById('vp-streak-text');
    const sessionEl = document.getElementById('vp-session-text');

    if (pill) pill.textContent = count + '/' + VERBS.length;
    if (stat) stat.textContent = count + ' / ' + VERBS.length;
    if (streakEl) streakEl.textContent = String(verbProgress.streak || 0);
    if (sessionEl) sessionEl.textContent = sessionCorrect + ' / ' + sessionAttempts;
  }

  /* ========================================================================
     TAB 1: REFERENCE TABLE
     ======================================================================== */

  function renderTable() {
    const tbody = document.getElementById('verbs-table-body');
    const countLabel = document.getElementById('verbs-count-label');
    if (!tbody) return;

    const q = searchQuery.trim().toLowerCase();
    const filtered = VERBS.filter(function (v) {
      if (activeGroup !== 'all' && v.group !== activeGroup) return false;
      if (!q) return true;
      return (
        v.v1.toLowerCase().includes(q) ||
        v.v2.toLowerCase().includes(q) ||
        v.v3.toLowerCase().includes(q) ||
        v.example.toLowerCase().includes(q)
      );
    });

    if (countLabel) {
      countLabel.textContent = activeTab === 'ref'
        ? (filtered.length + ' of ' + VERBS.length + ' verbs — click speaker to listen')
        : ('Standalone Irregular Verbs Trainer — separate from grammar lessons');
    }

    if (!filtered.length) {
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; padding: 28px; color: var(--text-muted);">No matching irregular verbs found.</td></tr>';
      return;
    }

    const html = filtered.map(function (v) {
      const speakPhrase = v.v1 + ', ' + v.v2.split('/')[0].trim() + ', ' + v.v3.split('/')[0].trim();
      const isMastered = Boolean(verbProgress.mastered[v.v1]);
      return (
        '<tr>' +
          '<td class="verb-form">' +
            (isMastered ? '<span class="verb-mastered-check" title="Mastered in Practice Trainer">✓</span>' : '') +
            escapeHtml(v.v1) +
          '</td>' +
          '<td class="verb-form verb-form-v2">' + escapeHtml(v.v2) + '</td>' +
          '<td class="verb-form verb-form-v3">' + escapeHtml(v.v3) + '</td>' +
          '<td><span class="verb-pattern-pill">' + escapeHtml(v.group) + '</span></td>' +
          '<td class="verb-example">' + escapeHtml(v.example) + '</td>' +
          '<td class="col-audio">' +
            '<button type="button" class="verb-speak-btn" data-speak="' + escapeHtml(speakPhrase) + '" title="Pronounce ' + escapeHtml(speakPhrase) + '" aria-label="Pronounce ' + escapeHtml(speakPhrase) + '">' +
              '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' +
                '<path d="M2.5 6v4h2.8l3.7 3V3L5.3 6H2.5z"/>' +
                '<path d="M11.5 5.3a3.8 3.8 0 0 1 0 5.4"/>' +
              '</svg>' +
            '</button>' +
          '</td>' +
        '</tr>'
      );
    }).join('');

    tbody.innerHTML = html;
  }

  /* ========================================================================
     TAB 2: STANDALONE PRACTICE TRAINER
     ======================================================================== */

  function getFilteredPool() {
    const p = verbProgress.pool || 'common';
    let list = VERBS;
    if (p === 'common') {
      list = VERBS.filter(function (v) { return COMMON_SET.has(v.v1); });
    } else if (p === 'unmastered') {
      list = VERBS.filter(function (v) { return !verbProgress.mastered[v.v1]; });
    } else if (p === 'AAA' || p === 'ABB' || p === 'ABC' || p === 'ABA') {
      list = VERBS.filter(function (v) { return v.group === p; });
    }
    return list;
  }

  function buildContextBlank(verb) {
    const candidates = []
      .concat(verb.v3.split('/').map(function (s) { return s.trim(); }))
      .concat(verb.v2.split('/').map(function (s) { return s.trim(); }))
      .filter(Boolean);

    // Sort longest first so e.g. 'forgotten' matches before 'forgot'
    candidates.sort(function (a, b) { return b.length - a.length; });

    for (let i = 0; i < candidates.length; i += 1) {
      const form = candidates[i];
      const escaped = form.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp('\\b(' + escaped + ')\\b', 'i');
      const m = verb.example.match(regex);
      if (m && typeof m.index === 'number') {
        const matched = m[1];
        const before = verb.example.slice(0, m.index);
        const after = verb.example.slice(m.index + matched.length);
        // Determine whether the matched form is V2 or V3 (or both)
        const v2Set = getAcceptedForms(verb.v2);
        const v3Set = getAcceptedForms(verb.v3);
        const lower = matched.toLowerCase();
        const formRole = v2Set.has(lower) && v3Set.has(lower)
          ? 'V2 / V3'
          : (v3Set.has(lower) ? 'Past Participle (V3)' : 'Past Simple (V2)');
        return { before: before, after: after, answer: matched, formRole: formRole };
      }
    }
    return null;
  }

  function makeRegularTrap(v1) {
    if (v1.endsWith('e')) return v1 + 'd';
    if (/[^aeiou]y$/.test(v1)) return v1.slice(0, -1) + 'ied';
    return v1 + 'ed';
  }

  function buildQuizOptions(verb) {
    const correctLabel = verb.v2 + '  —  ' + verb.v3;
    const seen = new Set([correctLabel.toLowerCase()]);
    const distractors = [];

    function tryAdd(v2, v3) {
      const label = v2 + '  —  ' + v3;
      const key = label.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        distractors.push({ label: label, isCorrect: false });
      }
    }

    const reg = makeRegularTrap(verb.v1);
    const v2Primary = verb.v2.split('/')[0].trim();
    const v3Primary = verb.v3.split('/')[0].trim();

    // Realistic grammar traps
    tryAdd(reg, reg);
    if (v2Primary !== v3Primary) {
      tryAdd(v2Primary, v2Primary);
      tryAdd(v3Primary, v3Primary);
      tryAdd(v3Primary, v2Primary);
    } else {
      tryAdd(verb.v1, v2Primary);
      tryAdd(v2Primary, v2Primary + 'en');
      tryAdd(reg, v2Primary);
    }
    tryAdd(verb.v1, verb.v1);

    // Pick 3 distractors
    const picked = distractors.slice(0, 3);
    const all = [{ label: correctLabel, isCorrect: true }].concat(picked);
    all.sort(function () { return Math.random() - 0.5; });
    return all;
  }

  function pickNextVerb() {
    let pool = getFilteredPool();
    if (verbProgress.drillMode === 'context') {
      const contextReady = pool.filter(function (v) { return Boolean(buildContextBlank(v)); });
      if (contextReady.length) pool = contextReady;
    }

    if (!pool.length) {
      currentVerb = null;
      renderPracticeEmpty();
      return;
    }

    // Prefer unmastered or missed verbs slightly, avoiding immediate repeats
    let candidates = pool.filter(function (v) {
      return recentV1s.indexOf(v.v1) === -1;
    });
    if (!candidates.length) {
      recentV1s = [];
      candidates = pool;
    }

    const missedPool = candidates.filter(function (v) { return Boolean(verbProgress.missed[v.v1]); });
    const source = (missedPool.length && Math.random() < 0.45) ? missedPool : candidates;
    const chosen = source[Math.floor(Math.random() * source.length)];

    currentVerb = chosen;
    recentV1s.push(chosen.v1);
    if (recentV1s.length > Math.min(12, Math.floor(pool.length / 2))) {
      recentV1s.shift();
    }

    currentContextData = verbProgress.drillMode === 'context' ? buildContextBlank(chosen) : null;
    currentQuizOptions = verbProgress.drillMode === 'quiz' ? buildQuizOptions(chosen) : [];
    selectedQuizIdx = null;
    vpChecked = false;
    vpHintVisible = false;

    renderPracticeCard();
  }

  function renderPracticeEmpty() {
    const stage = document.getElementById('verbs-practice-stage');
    if (!stage) return;
    stage.innerHTML =
      '<div class="summary-card">' +
        '<div class="summary-header">' +
          '<div class="summary-badge-icon">✓</div>' +
          '<div>' +
            '<h2>All Verbs Mastered in This Pool!</h2>' +
            '<p>Switch to <strong>All 122</strong> to keep practicing or reset your irregular verbs progress.</p>' +
          '</div>' +
        '</div>' +
      '</div>';
    updatePracticeActionBar();
  }

  function renderPracticeCard() {
    const stage = document.getElementById('verbs-practice-stage');
    if (!stage || !currentVerb) return;

    const v = currentVerb;
    const drill = verbProgress.drillMode || 'forms';
    const isMastered = Boolean(verbProgress.mastered[v.v1]);

    let bodyHtml = '';

    if (drill === 'forms') {
      bodyHtml =
        '<div class="vp-top-row">' +
          '<div class="vp-v1-wrap">' +
            '<span class="vp-v1-label">Base Verb (V1)</span>' +
            '<span class="vp-v1-word">' + escapeHtml(v.v1) + '</span>' +
          '</div>' +
          '<div style="display:flex;align-items:center;gap:8px;">' +
            (isMastered ? '<span class="lesson-badge">Mastered ✓</span>' : '') +
            '<span class="verb-pattern-pill" id="vp-pattern-badge" title="Conjugation pattern" hidden>' + escapeHtml(v.group) + '</span>' +
          '</div>' +
        '</div>' +
        '<div class="vp-inputs-grid">' +
          '<div class="vp-input-group">' +
            '<label for="vp-input-v2">Past Simple (V2)</label>' +
            '<input type="text" id="vp-input-v2" class="full-text-input" placeholder="e.g. ' + (v.v1 === 'write' ? 'wrote' : 'type V2…') + '" autocomplete="off" spellcheck="false">' +
          '</div>' +
          '<div class="vp-input-group">' +
            '<label for="vp-input-v3">Past Participle (V3)</label>' +
            '<input type="text" id="vp-input-v3" class="full-text-input" placeholder="e.g. ' + (v.v1 === 'write' ? 'written' : 'type V3…') + '" autocomplete="off" spellcheck="false">' +
          '</div>' +
        '</div>';
    } else if (drill === 'context' && currentContextData) {
      bodyHtml =
        '<div class="vp-top-row">' +
          '<span class="vp-v1-label">Complete the sentence with the correct irregular form</span>' +
          '<span class="verb-pattern-pill">' + escapeHtml(currentContextData.formRole) + '</span>' +
        '</div>' +
        '<div class="vp-context-sentence">' +
          escapeHtml(currentContextData.before) +
          '<input type="text" id="vp-input-ctx" class="inline-blank-input" placeholder="…" autocomplete="off" spellcheck="false">' +
          '<span class="vp-context-cue">(' + escapeHtml(v.v1) + ')</span>' +
          escapeHtml(currentContextData.after) +
        '</div>';
    } else {
      bodyHtml =
        '<div class="vp-top-row">' +
          '<div class="vp-v1-wrap">' +
            '<span class="vp-v1-label">Choose V2 — V3 for</span>' +
            '<span class="vp-v1-word">' + escapeHtml(v.v1) + '</span>' +
          '</div>' +
          '<span class="verb-pattern-pill" id="vp-pattern-badge" title="Conjugation pattern" hidden>' + escapeHtml(v.group) + '</span>' +
        '</div>' +
        '<div class="vp-quiz-grid" id="vp-quiz-grid">' +
          currentQuizOptions.map(function (opt, idx) {
            return (
              '<button type="button" class="vp-quiz-option" data-quiz-idx="' + idx + '">' +
                '<span class="mc-key">' + (idx + 1) + '</span>' +
                '<span>' + escapeHtml(opt.label) + '</span>' +
              '</button>'
            );
          }).join('') +
        '</div>';
    }

    stage.innerHTML =
      '<div class="vp-card">' +
        '<div class="vp-prompt-box">' + bodyHtml + '</div>' +
        '<div id="vp-hint-slot" hidden></div>' +
        '<div id="vp-feedback-slot" hidden></div>' +
      '</div>';

    // Wire inputs & quiz clicks
    if (drill === 'forms') {
      const i2 = document.getElementById('vp-input-v2');
      const i3 = document.getElementById('vp-input-v3');
      [i2, i3].forEach(function (inp) {
        if (!inp) return;
        inp.addEventListener('input', function () {
          inp.classList.remove('input-correct', 'input-wrong');
          if (vpChecked) {
            vpChecked = false;
            updatePracticeActionBar();
          }
        });
      });
      if (i2) setTimeout(function () { i2.focus(); }, 20);
    } else if (drill === 'context') {
      const ctxInp = document.getElementById('vp-input-ctx');
      if (ctxInp) {
        ctxInp.addEventListener('input', function () {
          ctxInp.classList.remove('input-correct', 'input-wrong');
          if (vpChecked) {
            vpChecked = false;
            updatePracticeActionBar();
          }
        });
        setTimeout(function () { ctxInp.focus(); }, 20);
      }
    } else if (drill === 'quiz') {
      const grid = document.getElementById('vp-quiz-grid');
      if (grid) {
        grid.addEventListener('click', function (e) {
          const btn = e.target.closest('.vp-quiz-option');
          if (!btn || vpChecked) return;
          selectedQuizIdx = Number(btn.getAttribute('data-quiz-idx'));
          grid.querySelectorAll('.vp-quiz-option').forEach(function (b, idx) {
            b.classList.toggle('selected', idx === selectedQuizIdx);
          });
        });
      }
    }

    updateMasteredBadges();
    updatePracticeActionBar();
  }

  function updatePracticeActionBar() {
    const primaryBtn = document.getElementById('vp-primary-btn');
    const hintBtn = document.getElementById('vp-hint-btn');
    const showBtn = document.getElementById('vp-show-btn');
    const skipBtn = document.getElementById('vp-skip-btn');
    const shortcutHint = document.getElementById('vp-shortcut-hint');

    const disabled = !currentVerb;
    if (hintBtn) hintBtn.disabled = disabled || vpHintVisible || vpChecked;
    if (showBtn) showBtn.disabled = disabled || vpChecked;

    if (primaryBtn) {
      primaryBtn.disabled = disabled;
      if (vpChecked) {
        primaryBtn.classList.add('is-next-mode');
        primaryBtn.innerHTML =
          '<span>Next Verb</span>' +
          '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
            '<path d="M3.5 8h9M9 4.5L12.5 8 9 11.5"/>' +
          '</svg>';
      } else {
        primaryBtn.classList.remove('is-next-mode');
        primaryBtn.innerHTML =
          '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
            '<path d="M3 8.5l3.3 3.3L13 4.8"/>' +
          '</svg>' +
          '<span>Check Answer</span>';
      }
    }

    if (skipBtn) skipBtn.hidden = vpChecked || disabled;
    if (shortcutHint) {
      if (vpChecked) {
        shortcutHint.textContent = 'Enter for next verb';
      } else if (verbProgress.drillMode === 'forms') {
        shortcutHint.textContent = 'Enter: V2 → V3 → Check';
      } else {
        shortcutHint.textContent = 'Enter to check';
      }
    }
  }

  function renderPracticeFeedback(kind) {
    const slot = document.getElementById('vp-feedback-slot');
    if (!slot || !currentVerb) return;

    const patternBadge = document.getElementById('vp-pattern-badge');
    if (patternBadge) patternBadge.hidden = false;

    const v = currentVerb;
    const speakPhrase = v.v1 + ', ' + v.v2.split('/')[0].trim() + ', ' + v.v3.split('/')[0].trim() + '. ' + v.example;
    const statusLabel = kind === 'correct'
      ? '✓ Correct! Verb mastered.'
      : kind === 'revealed'
        ? 'Answer Revealed'
        : '✕ Not quite right — review the forms below.';

    slot.hidden = false;
    slot.innerHTML =
      '<div class="feedback-banner ' + kind + '">' +
        '<div class="feedback-top">' +
          '<span class="feedback-status">' + escapeHtml(statusLabel) + '</span>' +
          '<button type="button" class="btn-audio" id="vp-listen-btn" title="Listen to verb forms and example">' +
            '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' +
              '<path d="M2.5 6v4h2.8l3.7 3V3L5.3 6H2.5z"/>' +
              '<path d="M11.5 5.3a3.8 3.8 0 0 1 0 5.4"/>' +
            '</svg>' +
            '<span>Listen</span>' +
          '</button>' +
        '</div>' +
        '<div class="vp-forms-recap">' +
          '<span class="vp-form-chip">V1: <strong>' + escapeHtml(v.v1) + '</strong></span>' +
          '<span class="vp-form-chip v2">V2: <strong>' + escapeHtml(v.v2) + '</strong></span>' +
          '<span class="vp-form-chip v3">V3: <strong>' + escapeHtml(v.v3) + '</strong></span>' +
        '</div>' +
        '<p class="feedback-explanation">Example: <em>' + escapeHtml(v.example) + '</em></p>' +
      '</div>';

    const listenBtn = document.getElementById('vp-listen-btn');
    if (listenBtn) {
      listenBtn.addEventListener('click', function () {
        if (global.SpeechManager) global.SpeechManager.speak(speakPhrase, listenBtn);
      });
    }
  }

  function handlePracticeCheck() {
    if (!currentVerb) return;
    const v = currentVerb;
    const drill = verbProgress.drillMode || 'forms';
    let isCorrect = false;

    if (drill === 'forms') {
      const i2 = document.getElementById('vp-input-v2');
      const i3 = document.getElementById('vp-input-v3');
      if (!i2 || !i3) return;
      if (!i2.value.trim() && !i3.value.trim()) {
        i2.focus();
        return;
      }
      const ok2 = matchesVerbField(i2.value, v.v2);
      const ok3 = matchesVerbField(i3.value, v.v3);
      i2.classList.add(ok2 ? 'input-correct' : 'input-wrong');
      i3.classList.add(ok3 ? 'input-correct' : 'input-wrong');
      isCorrect = ok2 && ok3;
    } else if (drill === 'context' && currentContextData) {
      const ctxInp = document.getElementById('vp-input-ctx');
      if (!ctxInp) return;
      if (!ctxInp.value.trim()) {
        ctxInp.focus();
        return;
      }
      isCorrect = normalizeForm(ctxInp.value) === normalizeForm(currentContextData.answer) ||
        (currentContextData.formRole.indexOf('V2') !== -1 && matchesVerbField(ctxInp.value, v.v2)) ||
        (currentContextData.formRole.indexOf('V3') !== -1 && matchesVerbField(ctxInp.value, v.v3));
      ctxInp.classList.add(isCorrect ? 'input-correct' : 'input-wrong');
    } else if (drill === 'quiz') {
      if (selectedQuizIdx === null) return;
      const grid = document.getElementById('vp-quiz-grid');
      const chosen = currentQuizOptions[selectedQuizIdx];
      isCorrect = Boolean(chosen && chosen.isCorrect);
      if (grid) {
        grid.querySelectorAll('.vp-quiz-option').forEach(function (btn, idx) {
          const opt = currentQuizOptions[idx];
          btn.classList.remove('selected');
          if (opt && opt.isCorrect) btn.classList.add('correct');
          else if (idx === selectedQuizIdx) btn.classList.add('wrong');
        });
      }
    }

    vpChecked = true;
    sessionAttempts += 1;

    if (isCorrect) {
      sessionCorrect += 1;
      verbProgress.streak = (verbProgress.streak || 0) + 1;
      verbProgress.mastered[v.v1] = Date.now();
      delete verbProgress.missed[v.v1];
    } else {
      verbProgress.streak = 0;
      verbProgress.missed[v.v1] = (verbProgress.missed[v.v1] || 0) + 1;
    }

    saveVerbProgress();
    updateMasteredBadges();
    renderPracticeFeedback(isCorrect ? 'correct' : 'wrong');
    updatePracticeActionBar();
  }

  function handlePracticeHint() {
    if (!currentVerb || vpHintVisible) return;
    const slot = document.getElementById('vp-hint-slot');
    if (!slot) return;
    const v = currentVerb;
    vpHintVisible = true;
    slot.hidden = false;

    const patternNote = v.group === 'AAA'
      ? 'Pattern AAA: all three forms are identical!'
      : v.group === 'ABB'
        ? 'Pattern ABB: V2 and V3 are identical.'
        : v.group === 'ABA'
          ? 'Pattern ABA: V3 returns to the base form (V1).'
          : 'Pattern ABC: all three forms are different.';

    const v2First = v.v2.split('/')[0].trim();
    const v3First = v.v3.split('/')[0].trim();
    const startsHint = 'Starts with: V2 → "' + v2First.slice(0, 2) + '…", V3 → "' + v3First.slice(0, 2) + '…"';

    slot.innerHTML =
      '<div class="hint-box">' +
        '<span class="hint-box-label">Hint:</span>' +
        '<span>' + escapeHtml(patternNote + ' ' + startsHint) + '</span>' +
      '</div>';
    updatePracticeActionBar();
  }

  function handlePracticeShowAnswer() {
    if (!currentVerb) return;
    const v = currentVerb;
    const drill = verbProgress.drillMode || 'forms';

    if (drill === 'forms') {
      const i2 = document.getElementById('vp-input-v2');
      const i3 = document.getElementById('vp-input-v3');
      if (i2) { i2.value = v.v2.split('/')[0].trim(); i2.classList.add('input-correct'); }
      if (i3) { i3.value = v.v3.split('/')[0].trim(); i3.classList.add('input-correct'); }
    } else if (drill === 'context' && currentContextData) {
      const ctxInp = document.getElementById('vp-input-ctx');
      if (ctxInp) { ctxInp.value = currentContextData.answer; ctxInp.classList.add('input-correct'); }
    } else if (drill === 'quiz') {
      const grid = document.getElementById('vp-quiz-grid');
      if (grid) {
        grid.querySelectorAll('.vp-quiz-option').forEach(function (btn, idx) {
          btn.classList.remove('selected');
          if (currentQuizOptions[idx] && currentQuizOptions[idx].isCorrect) {
            btn.classList.add('correct');
          }
        });
      }
    }

    vpChecked = true;
    verbProgress.streak = 0;
    verbProgress.missed[v.v1] = (verbProgress.missed[v.v1] || 0) + 1;
    saveVerbProgress();
    updateMasteredBadges();
    renderPracticeFeedback('revealed');
    updatePracticeActionBar();
  }

  function switchTab(tab) {
    activeTab = tab === 'practice' ? 'practice' : 'ref';
    const refTab = document.getElementById('verbs-tab-ref');
    const pracTab = document.getElementById('verbs-tab-practice');
    const refPanel = document.getElementById('verbs-panel-ref');
    const pracPanel = document.getElementById('verbs-panel-practice');

    if (refTab) {
      refTab.classList.toggle('active', activeTab === 'ref');
      refTab.setAttribute('aria-selected', String(activeTab === 'ref'));
    }
    if (pracTab) {
      pracTab.classList.toggle('active', activeTab === 'practice');
      pracTab.setAttribute('aria-selected', String(activeTab === 'practice'));
    }
    if (refPanel) refPanel.hidden = activeTab !== 'ref';
    if (pracPanel) pracPanel.hidden = activeTab !== 'practice';

    updateMasteredBadges();
    if (activeTab === 'ref') {
      renderTable();
      const input = document.getElementById('verbs-search-input');
      if (input) setTimeout(function () { input.focus(); }, 25);
    } else {
      syncPracticeChips();
      if (!currentVerb) pickNextVerb();
      else renderPracticeCard();
    }
  }

  function syncPracticeChips() {
    const drillWrap = document.getElementById('verbs-drill-modes');
    if (drillWrap) {
      drillWrap.querySelectorAll('.filter-chip').forEach(function (c) {
        c.classList.toggle('active', c.getAttribute('data-drill') === verbProgress.drillMode);
      });
    }
    const poolWrap = document.getElementById('verbs-practice-pool');
    if (poolWrap) {
      poolWrap.querySelectorAll('.filter-chip').forEach(function (c) {
        c.classList.toggle('active', c.getAttribute('data-pool') === verbProgress.pool);
      });
    }
  }

  function syncAccentLabels() {
    const label = global.SpeechManager ? global.SpeechManager.getAccentLabel() : 'US';
    const modalLabel = document.getElementById('verbs-accent-label');
    const mainLabel = document.getElementById('accent-toggle-label');
    if (modalLabel) modalLabel.textContent = label;
    if (mainLabel) mainLabel.textContent = label;
  }

  function open(initialTab) {
    init();
    const modal = document.getElementById('irregular-verbs-modal');
    if (!modal) return;
    modal.hidden = false;
    syncAccentLabels();
    updateMasteredBadges();
    switchTab(initialTab || activeTab || 'ref');
  }

  function close() {
    const modal = document.getElementById('irregular-verbs-modal');
    if (modal) modal.hidden = true;
    if (global.SpeechManager) global.SpeechManager.stop();
  }

  function isOpen() {
    const modal = document.getElementById('irregular-verbs-modal');
    return Boolean(modal && !modal.hidden);
  }

  function init() {
    if (initialized) return;
    initialized = true;

    const modal = document.getElementById('irregular-verbs-modal');
    const closeBtn = document.getElementById('verbs-modal-close');
    const searchInput = document.getElementById('verbs-search-input');
    const chipsContainer = document.getElementById('verbs-filter-chips');
    const tbody = document.getElementById('verbs-table-body');
    const accentBtn = document.getElementById('verbs-accent-toggle');

    const refTab = document.getElementById('verbs-tab-ref');
    const pracTab = document.getElementById('verbs-tab-practice');
    const jumpPracticeBtn = document.getElementById('verbs-jump-practice-btn');
    const drillWrap = document.getElementById('verbs-drill-modes');
    const poolWrap = document.getElementById('verbs-practice-pool');
    const vpPrimaryBtn = document.getElementById('vp-primary-btn');
    const vpHintBtn = document.getElementById('vp-hint-btn');
    const vpShowBtn = document.getElementById('vp-show-btn');
    const vpSkipBtn = document.getElementById('vp-skip-btn');
    const vpResetBtn = document.getElementById('vp-reset-progress-btn');

    if (closeBtn) closeBtn.addEventListener('click', close);

    if (modal) {
      modal.addEventListener('click', function (e) {
        if (e.target === modal) close();
      });
    }

    if (refTab) refTab.addEventListener('click', function () { switchTab('ref'); });
    if (pracTab) pracTab.addEventListener('click', function () { switchTab('practice'); });
    if (jumpPracticeBtn) jumpPracticeBtn.addEventListener('click', function () { switchTab('practice'); });

    if (searchInput) {
      searchInput.addEventListener('input', function () {
        searchQuery = searchInput.value;
        renderTable();
      });
    }

    if (chipsContainer) {
      chipsContainer.addEventListener('click', function (e) {
        const chip = e.target.closest('.filter-chip');
        if (!chip) return;
        activeGroup = chip.getAttribute('data-group') || 'all';
        chipsContainer.querySelectorAll('.filter-chip').forEach(function (c) {
          c.classList.toggle('active', c === chip);
        });
        renderTable();
      });
    }

    if (tbody) {
      tbody.addEventListener('click', function (e) {
        const btn = e.target.closest('.verb-speak-btn');
        if (!btn) return;
        const phrase = btn.getAttribute('data-speak');
        if (global.SpeechManager) {
          global.SpeechManager.speak(phrase, btn);
        }
      });
    }

    if (accentBtn) {
      accentBtn.addEventListener('click', function () {
        if (global.SpeechManager) {
          global.SpeechManager.toggleAccent();
          syncAccentLabels();
        }
      });
    }

    if (drillWrap) {
      drillWrap.addEventListener('click', function (e) {
        const chip = e.target.closest('.filter-chip');
        if (!chip) return;
        verbProgress.drillMode = chip.getAttribute('data-drill') || 'forms';
        saveVerbProgress();
        syncPracticeChips();
        pickNextVerb();
      });
    }

    if (poolWrap) {
      poolWrap.addEventListener('click', function (e) {
        const chip = e.target.closest('.filter-chip');
        if (!chip) return;
        verbProgress.pool = chip.getAttribute('data-pool') || 'common';
        recentV1s = [];
        saveVerbProgress();
        syncPracticeChips();
        pickNextVerb();
      });
    }

    if (vpPrimaryBtn) {
      vpPrimaryBtn.addEventListener('click', function () {
        if (vpChecked) pickNextVerb();
        else handlePracticeCheck();
      });
    }
    if (vpHintBtn) vpHintBtn.addEventListener('click', handlePracticeHint);
    if (vpShowBtn) vpShowBtn.addEventListener('click', handlePracticeShowAnswer);
    if (vpSkipBtn) vpSkipBtn.addEventListener('click', pickNextVerb);

    if (vpResetBtn) {
      vpResetBtn.addEventListener('click', function () {
        const ok = global.confirm('Reset your Irregular Verbs mastery and streak? Grammar lessons progress will not be affected.');
        if (!ok) return;
        const prevDrill = verbProgress.drillMode;
        const prevPool = verbProgress.pool;
        verbProgress = defaultVerbProgress();
        verbProgress.drillMode = prevDrill;
        verbProgress.pool = prevPool;
        sessionCorrect = 0;
        sessionAttempts = 0;
        recentV1s = [];
        saveVerbProgress();
        updateMasteredBadges();
        pickNextVerb();
      });
    }

    // Keyboard shortcuts inside Practice Trainer (Enter: V2 -> V3 -> Check -> Next, 1-4 in Quick Quiz)
    document.addEventListener('keydown', function (e) {
      if (!isOpen() || activeTab !== 'practice' || !currentVerb) return;

      if (e.key === 'Enter') {
        const activeEl = document.activeElement;
        const tag = activeEl ? activeEl.tagName : '';
        if (tag === 'BUTTON' && !activeEl.classList.contains('vp-quiz-option')) return;
        e.preventDefault();
        if (vpChecked) {
          pickNextVerb();
          return;
        }
        // In Type V2 & V3 mode: pressing Enter in V2 jumps directly to V3 without submitting
        if (verbProgress.drillMode === 'forms' && activeEl && activeEl.id === 'vp-input-v2') {
          const i3 = document.getElementById('vp-input-v3');
          if (i3) {
            i3.focus();
            i3.select();
            return;
          }
        }
        if (verbProgress.drillMode === 'forms' && activeEl && activeEl.id === 'vp-input-v3') {
          const i2 = document.getElementById('vp-input-v2');
          if (i2 && !i2.value.trim()) {
            i2.focus();
            return;
          }
        }
        handlePracticeCheck();
        return;
      }

      if (verbProgress.drillMode === 'quiz' && !vpChecked && /^[1-4]$/.test(e.key)) {
        const idx = Number(e.key) - 1;
        if (idx < currentQuizOptions.length) {
          e.preventDefault();
          selectedQuizIdx = idx;
          const grid = document.getElementById('vp-quiz-grid');
          if (grid) {
            grid.querySelectorAll('.vp-quiz-option').forEach(function (b, i) {
              b.classList.toggle('selected', i === selectedQuizIdx);
            });
          }
        }
      }
    });

    updateMasteredBadges();
  }

  global.IrregularVerbs = {
    VERBS: VERBS,
    init: init,
    open: open,
    close: close,
    isOpen: isOpen
  };
})(window);
