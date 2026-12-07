/**
 * js/exercises.js
 * Rendering, smart validation, answer normalization, LCS word diff, near-typo detection,
 * type-to-pick word builder, and state helpers for all English Grammar Academy exercise types:
 *   1. fill-blank        6. context-cloze
 *   2. multiple-choice   7. match-pairs     (v9)
 *   3. word-builder      8. categorize      (v9)
 *   4. fix-mistake       9. translate       (v9, RU -> EN, validated like transform)
 *   5. transform        10. timeline-pick   (v9, MC with inline SVG timelines)
 *                       11. speak           (v9, Web Speech recognition + typed fallback)
 *
 * checkAnswer() result shape:
 *   { empty, isCorrect, nearTypo, userDisplay, correctDisplay, diffHtml,
 *     nudge?: "apostrophe", nudgeWords?: ["doesn't", ...] }
 *   `nudge: "apostrophe"` means the answer was ACCEPTED although the learner dropped an
 *   apostrophe in a contraction (doesnt -> doesn't). Real-word forms (its, were, well, wed,
 *   ill, hell, shell, wont, id, lets, hed, shed, whos) are never auto-repaired.
 *
 * KEYBOARD CONTRACT (the widgets themselves never bind global keys; app.js routes keys here):
 *   - Digits 1..9  -> ExerciseEngine.selectByNumber(widgetEl, exercise, n)
 *       multiple-choice / timeline-pick : select option n
 *       match-pairs : 1st press picks left item n, next press links it to right item n
 *       categorize  : drops the active (auto-selected) item into category n
 *     Returns true when it consumed the key.
 *   - M            -> ExerciseEngine.toggleMic(widgetEl, exercise)  (speak only)
 *   - Backspace    -> handleWordBuilderBackspace (word-builder) / undoLast (match-pairs, categorize)
 *   - Letters      -> handleWordBuilderTypePick (word-builder only)
 *   ExerciseEngine.getWidgetKeys(type) lists the keys a type consumes;
 *   ExerciseEngine.isNewKeyboardType(type) is true for match-pairs, categorize, timeline-pick, speak.
 *   Widgets only talk to the app through return values and callbacks.onInteraction().
 */
(function (global) {
  'use strict';

  const TYPE_LABELS = {
    'fill-blank': 'Fill in the Blank',
    'multiple-choice': 'Multiple Choice',
    'word-builder': 'Word Builder',
    'fix-mistake': 'Fix the Mistake',
    'transform': 'Sentence Transform',
    'context-cloze': 'Context Cloze',
    'match-pairs': 'Match Pairs',
    'categorize': 'Categorize',
    'translate': 'Translate RU→EN',
    'timeline-pick': 'Timeline',
    'speak': 'Speak'
  };

  const NEW_KEYBOARD_TYPES = ['match-pairs', 'categorize', 'timeline-pick', 'speak'];
  const WIDGET_KEYS = {
    'multiple-choice': ['1-9'],
    'timeline-pick': ['1-9'],
    'match-pairs': ['1-9', 'Backspace'],
    'categorize': ['1-9', 'Backspace'],
    'word-builder': ['a-z', '0-9', "'", 'Backspace'],
    'speak': ['m']
  };

  /* ------------------------------------------------------------------------
     MISSING-APOSTROPHE TOLERANCE
     Apostrophe-less spelling -> contraction. Only forms that are NOT real English
     words. NEVER add: its, were, well, wed, ill, hell, shell, wont, id, lets, hed,
     shed, whos (they are real words / other grammar points).
     ------------------------------------------------------------------------ */
  const APOSTROPHE_REPAIRS = {
    dont: "don't", doesnt: "doesn't", didnt: "didn't", isnt: "isn't", arent: "aren't",
    wasnt: "wasn't", werent: "weren't", havent: "haven't", hasnt: "hasn't", hadnt: "hadn't",
    wouldnt: "wouldn't", couldnt: "couldn't", shouldnt: "shouldn't", mustnt: "mustn't",
    neednt: "needn't", mightnt: "mightn't", oughtnt: "oughtn't", shant: "shan't",
    cant: "can't", aint: "ain't",
    im: "i'm", ive: "i've", youre: "you're", youve: "you've", youll: "you'll", youd: "you'd",
    theyre: "they're", theyve: "they've", theyll: "they'll", theyd: "they'd",
    weve: "we've", hes: "he's", shes: "she's", itll: "it'll",
    thats: "that's", whats: "what's", theres: "there's", heres: "here's", wheres: "where's",
    thatll: "that'll", therell: "there'll",
    wouldve: "would've", couldve: "could've", shouldve: "should've", mightve: "might've", mustve: "must've"
  };
  const APOSTROPHE_NEVER = new Set(['its', 'were', 'well', 'wed', 'ill', 'hell', 'shell', 'wont', 'id', 'lets', 'hed', 'shed', 'whos']);
  Object.keys(APOSTROPHE_REPAIRS).forEach(function (k) {
    if (APOSTROPHE_NEVER.has(k)) delete APOSTROPHE_REPAIRS[k];
  });

  const ZERO_ARTICLE_TOKENS = new Set([
    '-', '—', '–', 'ø', '0', 'x', 'none', 'nothing', 'no article', 'zero article', '(no article)', '(nothing)', '(zero article)'
  ]);

  // Unambiguous English contractions -> canonical full form
  // (who's, what's, that's, there's are handled in AMBIGUOUS_CONTRACTIONS for is/has)
  const FIXED_CONTRACTIONS = [
    [/\bdon't\b/g, 'do not'],
    [/\bdoesn't\b/g, 'does not'],
    [/\bdidn't\b/g, 'did not'],
    [/\bisn't\b/g, 'is not'],
    [/\baren't\b/g, 'are not'],
    [/\bwasn't\b/g, 'was not'],
    [/\bweren't\b/g, 'were not'],
    [/\bhaven't\b/g, 'have not'],
    [/\bhasn't\b/g, 'has not'],
    [/\bhadn't\b/g, 'had not'],
    [/\bwon't\b/g, 'will not'],
    [/\bwouldn't\b/g, 'would not'],
    [/\bshan't\b/g, 'shall not'],
    [/\bcan't\b/g, 'cannot'],
    [/\bcan\s+not\b/g, 'cannot'],
    [/\bcouldn't\b/g, 'could not'],
    [/\bshouldn't\b/g, 'should not'],
    [/\bmustn't\b/g, 'must not'],
    [/\bmightn't\b/g, 'might not'],
    [/\bneedn't\b/g, 'need not'],
    [/\boughtn't\b/g, 'ought not'],
    [/\bi'm\b/g, 'i am'],
    [/\byou're\b/g, 'you are'],
    [/\bwe're\b/g, 'we are'],
    [/\bthey're\b/g, 'they are'],
    [/\bi've\b/g, 'i have'],
    [/\byou've\b/g, 'you have'],
    [/\bwe've\b/g, 'we have'],
    [/\bthey've\b/g, 'they have'],
    [/\bwould've\b/g, 'would have'],
    [/\bcould've\b/g, 'could have'],
    [/\bshould've\b/g, 'should have'],
    [/\bmight've\b/g, 'might have'],
    [/\bmust've\b/g, 'must have'],
    [/\bi'll\b/g, 'i will'],
    [/\byou'll\b/g, 'you will'],
    [/\bhe'll\b/g, 'he will'],
    [/\bshe'll\b/g, 'she will'],
    [/\bit'll\b/g, 'it will'],
    [/\bwe'll\b/g, 'we will'],
    [/\bthey'll\b/g, 'they will'],
    [/\bthat'll\b/g, 'that will'],
    [/\bthere'll\b/g, 'there will'],
    [/\blet's\b/g, 'let us'],
    [/\bhere's\b/g, 'here is'],
    [/\bwhere's\b/g, 'where is'],
    [/\bwhen's\b/g, 'when is'],
    [/\bwhy's\b/g, 'why is'],
    [/\bhow's\b/g, 'how is'],
    // Standalone contracted verb forms used inside blanks (e.g. 're, 've, 'll, 'm)
    [/(^|\s)'re\b/g, '$1are'],
    [/(^|\s)'ve\b/g, '$1have'],
    [/(^|\s)'ll\b/g, '$1will'],
    [/(^|\s)'m\b/g, '$1am']
  ];

  // Ambiguous contractions that can mean two valid grammatical expansions
  const AMBIGUOUS_CONTRACTIONS = [
    { re: /\b(he|she|it|who|what|that|there)'s\b/, expansions: ['$1 is', '$1 has'] },
    { re: /\b(i|you|he|she|it|we|they)'d\b/, expansions: ['$1 would', '$1 had'] },
    { re: /(^|\s)'s\b/, expansions: ['$1is', '$1has'] },
    { re: /(^|\s)'d\b/, expansions: ['$1would', '$1had'] }
  ];

  // Known grammar-confusable word groups that must NEVER be treated as innocent near-typos
  const GRAMMAR_SWAP_GROUPS = [
    ['have', 'has', 'had'],
    ['was', 'were'],
    ['is', 'are', 'am'],
    ['do', 'does', 'did'],
    ['will', 'would'],
    ['can', 'could'],
    ['shall', 'should'],
    ['may', 'might'],
    ['their', 'there', "they're"],
    ['then', 'than'],
    ['who', 'whom', 'whose'],
    ['since', 'for'],
    ['by', 'until'],
    ['a', 'an', 'the'],
    ['this', 'that', 'these', 'those'],
    ['much', 'many'],
    ['some', 'any'],
    ['other', 'another', 'others'],
    ['where', 'were'],
    ['whoever', 'whomever'],
    ['advice', 'advise'],
    ['affect', 'effect'],
    ['loose', 'lose'],
    ['quiet', 'quite'],
    ['whose', "who's"]
  ];

  // Typing buffer for word-builder type-to-pick
  let wbTypeBuffer = '';
  let wbTypeTimer = null;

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

  function baseNormalize(raw) {
    let s = String(raw == null ? '' : raw);
    // Normalize curly apostrophes & quotes
    s = s.replace(/[\u2018\u2019\u201A\u201B\u00B4`]/g, "'");
    s = s.replace(/[\u201C\u201D\u201E\u201F]/g, '"');
    s = s.replace(/[\u2013\u2014]/g, '-');
    s = s.toLowerCase().trim();
    // Collapse internal whitespace
    s = s.replace(/\s+/g, ' ');
    // Collapse stray spaces inside contractions (e.g. "don ' t", "don' t", "don 't", "we' ve")
    // while NEVER collapsing plural possessives like "grandparents' cottage"
    s = s.replace(/([a-z])\s+'\s+(t|s|m|d|re|ve|ll)\b/g, "$1'$2");
    s = s.replace(/([a-z])\s+'(t|s|m|d|re|ve|ll)\b/g, "$1'$2");
    s = s.replace(/([a-z])'\s+(t|s|m|d|re|ve|ll)\b/g, "$1'$2");
    // Remove space before punctuation
    s = s.replace(/\s+([.,?!;:])/g, '$1');
    // Strip trailing sentence punctuation
    s = s.replace(/[.?!,;]+$/g, '').trim();
    return s;
  }

  function expandNormalizedVariants(raw) {
    let base = baseNormalize(raw);
    for (let i = 0; i < FIXED_CONTRACTIONS.length; i += 1) {
      base = base.replace(FIXED_CONTRACTIONS[i][0], FIXED_CONTRACTIONS[i][1]);
    }

    let variants = [base];

    for (let a = 0; a < AMBIGUOUS_CONTRACTIONS.length; a += 1) {
      const rule = AMBIGUOUS_CONTRACTIONS[a];
      let safety = 0;
      while (variants.some(function (v) { return rule.re.test(v); }) && safety < 4 && variants.length < 24) {
        const next = [];
        variants.forEach(function (v) {
          if (rule.re.test(v)) {
            rule.expansions.forEach(function (exp) {
              next.push(v.replace(rule.re, exp));
            });
          } else {
            next.push(v);
          }
        });
        variants = next;
        safety += 1;
      }
    }

    // Include comma-stripped variants so optional commas in conditionals/clauses don't cause unfair rejections
    const result = new Set();
    variants.forEach(function (v) {
      const cleaned = v.replace(/\s+/g, ' ').trim();
      result.add(cleaned);
      const noCommas = cleaned.replace(/,/g, '').replace(/\s+/g, ' ').trim();
      if (noCommas) result.add(noCommas);
    });
    return result;
  }

  function isZeroArticleAnswer(str) {
    const n = baseNormalize(str);
    return n === '' || ZERO_ARTICLE_TOKENS.has(n);
  }

  function matchesAnyAnswer(userInput, acceptedList) {
    if (!Array.isArray(acceptedList) || !acceptedList.length) return false;
    const rawUser = String(userInput == null ? '' : userInput).trim();

    // Special handling when an exercise explicitly expects zero article ("-", "Ø", "no article", "")
    const expectsZeroArticle = acceptedList.some(function (ans) {
      return isZeroArticleAnswer(ans);
    });
    if (expectsZeroArticle && isZeroArticleAnswer(rawUser)) {
      return true;
    }

    if (!rawUser) return false;

    const userVariants = expandNormalizedVariants(rawUser);
    for (let i = 0; i < acceptedList.length; i += 1) {
      const ans = acceptedList[i];
      if (ans == null) continue;
      const ansVariants = expandNormalizedVariants(ans);
      for (const uv of userVariants) {
        if (ansVariants.has(uv)) {
          return true;
        }
      }
    }
    return false;
  }

  /* ========================================================================
     WORD-LEVEL LCS DIFF & SMART NEAR-TYPO DETECTOR
     ======================================================================== */

  function levenshtein(a, b) {
    const m = a.length;
    const n = b.length;
    if (m === 0) return n;
    if (n === 0) return m;
    let prev = new Array(n + 1);
    let curr = new Array(n + 1);
    for (let j = 0; j <= n; j += 1) prev[j] = j;

    for (let i = 1; i <= m; i += 1) {
      curr[0] = i;
      const ca = a.charCodeAt(i - 1);
      for (let j = 1; j <= n; j += 1) {
        const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
        curr[j] = Math.min(
          prev[j] + 1,
          curr[j - 1] + 1,
          prev[j - 1] + cost
        );
      }
      const tmp = prev;
      prev = curr;
      curr = tmp;
    }
    return prev[n];
  }

  function isIrregularVerbPair(w1, w2) {
    if (!global.IrregularVerbs || !Array.isArray(global.IrregularVerbs.VERBS)) return false;
    const verbs = global.IrregularVerbs.VERBS;
    for (let i = 0; i < verbs.length; i += 1) {
      const v = verbs[i];
      const forms = [v.v1]
        .concat(v.v2.split('/'))
        .concat(v.v3.split('/'))
        .map(function (s) { return s.trim().toLowerCase(); });
      if (forms.indexOf(w1) !== -1 && forms.indexOf(w2) !== -1) {
        return true;
      }
    }
    return false;
  }

  function isGrammarSwap(w1, w2) {
    const a = w1.toLowerCase();
    const b = w2.toLowerCase();
    if (a === b) return false;

    // 1. Known confusable grammar groups
    for (let i = 0; i < GRAMMAR_SWAP_GROUPS.length; i += 1) {
      const grp = GRAMMAR_SWAP_GROUPS[i];
      if (grp.indexOf(a) !== -1 && grp.indexOf(b) !== -1) {
        return true;
      }
    }

    // 2. Direct inflectional suffix additions/removals (-s, -es, -d, -ed, -ing)
    const suffixes = ['s', 'es', 'd', 'ed', 'ing'];
    for (let s = 0; s < suffixes.length; s += 1) {
      const suf = suffixes[s];
      if (a === b + suf || b === a + suf) {
        return true;
      }
    }

    // 3. Inflectional ending swap on the same stem (e.g. lives/lived, studies/studied, decides/decided)
    const stemRe = /(ies|ied|ing|es|ed|s|d)$/;
    const stemA = a.replace(stemRe, '');
    const stemB = b.replace(stemRe, '');
    if ((stemA !== a || stemB !== b) && stemA.length >= 3 && stemA === stemB) {
      return true;
    }

    // 4. Irregular verb tense swaps (e.g. began/begun, drank/drunk, write/wrote, spend/spent)
    if (isIrregularVerbPair(a, b)) {
      return true;
    }

    return false;
  }

  function tokenizeWordsForTypo(normalizedStr) {
    return String(normalizedStr || '')
      .replace(/[.,?!;:()"]/g, '')
      .split(/\s+/)
      .filter(Boolean);
  }

  /**
   * Returns true ONLY when:
   *  - !isCorrect, AND
   *  - Same word count as an accepted answer, AND
   *  - Exactly 1 word differs with Levenshtein distance === 1, AND
   *  - Both differing words have length >= 5 AND are NOT a grammar ending/form swap.
   */
  function isNearTypo(userText, acceptedAnswers) {
    const rawUser = String(userText == null ? '' : userText).trim();
    if (!rawUser || !Array.isArray(acceptedAnswers) || !acceptedAnswers.length) return false;
    if (matchesAnyAnswer(rawUser, acceptedAnswers)) return false;

    const userVariants = expandNormalizedVariants(rawUser);

    for (let i = 0; i < acceptedAnswers.length; i += 1) {
      const ans = acceptedAnswers[i];
      if (ans == null) continue;
      const ansVariants = expandNormalizedVariants(ans);

      for (const uv of userVariants) {
        const uWords = tokenizeWordsForTypo(uv);
        if (!uWords.length) continue;

        for (const av of ansVariants) {
          const aWords = tokenizeWordsForTypo(av);
          if (uWords.length !== aWords.length) continue;

          const diffs = [];
          for (let w = 0; w < uWords.length; w += 1) {
            if (uWords[w] !== aWords[w]) {
              diffs.push([uWords[w], aWords[w]]);
              if (diffs.length > 1) break;
            }
          }

          if (diffs.length === 1) {
            const w1 = diffs[0][0];
            const w2 = diffs[0][1];
            if (w1.length >= 5 && w2.length >= 5 && levenshtein(w1, w2) === 1 && !isGrammarSwap(w1, w2)) {
              return true;
            }
          }
        }
      }
    }

    return false;
  }

  /**
   * Compare a user string against accepted answers (reusing full normalization + contractions).
   * Used by Dictation Mode and external callers.
   */
  function compareStrings(userText, acceptedAnswers) {
    const list = Array.isArray(acceptedAnswers) ? acceptedAnswers : [acceptedAnswers];
    const ev = evaluateText(userText, list);
    const nearTypo = !ev.ok && isNearTypo(userText, list);
    const out = { isCorrect: ev.ok, nearTypo: nearTypo };
    if (ev.nudge) {
      out.nudge = ev.nudge;
      out.nudgeWords = ev.nudgeWords;
    }
    return out;
  }

  /**
   * Restore apostrophes in contractions the learner typed without one (doesnt -> doesn't).
   * Returns { text, words: [restored contractions] }. Real-word forms are left untouched.
   */
  function repairApostrophes(raw) {
    const words = [];
    const text = baseNormalize(raw).replace(/[a-z']+/g, function (tok) {
      if (tok.indexOf("'") !== -1) return tok;
      if (Object.prototype.hasOwnProperty.call(APOSTROPHE_REPAIRS, tok)) {
        words.push(APOSTROPHE_REPAIRS[tok].replace(/^i'/, "I'"));
        return APOSTROPHE_REPAIRS[tok];
      }
      return tok;
    });
    return { text: text, words: words };
  }

  /**
   * Single entry point for every text-validated type.
   * -> { ok, nudge?: 'apostrophe', nudgeWords?: [] }
   */
  function evaluateText(userInput, acceptedList) {
    if (matchesAnyAnswer(userInput, acceptedList)) return { ok: true };
    const raw = String(userInput == null ? '' : userInput).trim();
    if (!raw) return { ok: false };
    const repaired = repairApostrophes(raw);
    if (repaired.words.length && matchesAnyAnswer(repaired.text, acceptedList)) {
      const uniq = repaired.words.filter(function (w, i, arr) { return arr.indexOf(w) === i; });
      return { ok: true, nudge: 'apostrophe', nudgeWords: uniq };
    }
    return { ok: false };
  }

  /** Strip ALL punctuation except apostrophes/hyphen-joins (speech transcripts have none). */
  function stripSpeechPunctuation(str) {
    return String(str == null ? '' : str)
      .replace(/[\u2018\u2019\u00B4`]/g, "'")
      .replace(/[.,!?;:"\u201C\u201D()\[\]]/g, ' ')
      .replace(/\s+-\s+|[\u2013\u2014]/g, ' ')
      .replace(/(\w)-(\w)/g, '$1 $2')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /** Validate a spoken/typed answer for `speak`: punctuation-insensitive, apostrophe-tolerant. */
  function evaluateSpeech(candidates, acceptedList) {
    const accepted = (acceptedList || []).map(stripSpeechPunctuation);
    const list = (Array.isArray(candidates) ? candidates : [candidates])
      .map(function (c) { return String(c == null ? '' : c).trim(); })
      .filter(Boolean);
    let best = null;
    for (let i = 0; i < list.length; i += 1) {
      const ev = evaluateText(stripSpeechPunctuation(list[i]), accepted);
      if (ev.ok && !ev.nudge) return { ok: true, text: list[i] };
      if (ev.ok && !best) best = Object.assign({ text: list[i] }, ev);
    }
    if (best) return best;
    return { ok: false, text: list[0] || '' };
  }

  /**
   * Word-level LCS diff returning safe HTML:
   *  - matching words plain
   *  - wrong/extra user words in <del class="diff-del">...</del>
   *  - missing/expected words in <ins class="diff-ins">...</ins>
   */
  function buildDiffHtml(userText, correctText) {
    const uTokens = String(userText == null ? '' : userText).trim().split(/\s+/).filter(Boolean);
    const cTokens = String(correctText == null ? '' : correctText).trim().split(/\s+/).filter(Boolean);
    if (!uTokens.length && !cTokens.length) return '';

    const m = uTokens.length;
    const n = cTokens.length;
    const uNorm = uTokens.map(baseNormalize);
    const cNorm = cTokens.map(baseNormalize);

    // Build LCS length table
    const dp = new Array(m + 1);
    for (let i = 0; i <= m; i += 1) {
      dp[i] = new Array(n + 1).fill(0);
    }
    for (let i = m - 1; i >= 0; i -= 1) {
      for (let j = n - 1; j >= 0; j -= 1) {
        if (uNorm[i] === cNorm[j]) {
          dp[i][j] = dp[i + 1][j + 1] + 1;
        } else {
          dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
        }
      }
    }

    // Backtrack ops, grouping deletions before insertions inside mismatch runs
    const rawOps = [];
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (uNorm[i] === cNorm[j]) {
        rawOps.push({ type: 'eq', text: cTokens[j] });
        i += 1;
        j += 1;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        rawOps.push({ type: 'del', text: uTokens[i] });
        i += 1;
      } else {
        rawOps.push({ type: 'ins', text: cTokens[j] });
        j += 1;
      }
    }
    while (i < m) {
      rawOps.push({ type: 'del', text: uTokens[i] });
      i += 1;
    }
    while (j < n) {
      rawOps.push({ type: 'ins', text: cTokens[j] });
      j += 1;
    }

    const parts = [];
    let idx = 0;
    while (idx < rawOps.length) {
      if (rawOps[idx].type === 'eq') {
        parts.push(escapeHtml(rawOps[idx].text));
        idx += 1;
      } else {
        const dels = [];
        const ins = [];
        while (idx < rawOps.length && rawOps[idx].type !== 'eq') {
          if (rawOps[idx].type === 'del') dels.push(rawOps[idx].text);
          else ins.push(rawOps[idx].text);
          idx += 1;
        }
        dels.forEach(function (w) {
          parts.push('<del class="diff-del">' + escapeHtml(w) + '</del>');
        });
        ins.forEach(function (w) {
          parts.push('<ins class="diff-ins">' + escapeHtml(w) + '</ins>');
        });
      }
    }

    return parts.join(' ');
  }

  /* ========================================================================
     WORD BUILDER HELPERS (INCLUDING MULTI-WORD TILE SOLVER)
     ======================================================================== */

  function shuffleTiles(tiles, answers) {
    const items = tiles.map(function (word, idx) {
      return { id: idx, text: word };
    });
    if (items.length <= 1) return items;

    const answerJoined = Array.isArray(answers) && answers.length ? baseNormalize(answers[0]) : '';

    // Fisher-Yates shuffle up to 6 attempts to ensure it's not accidentally pre-solved
    for (let attempt = 0; attempt < 6; attempt += 1) {
      for (let i = items.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = items[i];
        items[i] = items[j];
        items[j] = tmp;
      }
      const candidate = baseNormalize(items.map(function (it) { return it.text; }).join(' '));
      if (candidate !== answerJoined) break;
    }
    return items;
  }

  function joinWordTiles(words) {
    let out = '';
    words.forEach(function (w, idx) {
      const isPunct = /^[.,?!;:]$/.test(w);
      if (idx === 0) {
        out += w;
      } else if (isPunct) {
        out += w;
      } else {
        out += ' ' + w;
      }
    });
    return out;
  }

  function findTileOrderForAnswer(shuffledTiles, targetAnswers) {
    const answers = Array.isArray(targetAnswers) ? targetAnswers : [targetAnswers];
    const n = shuffledTiles.length;
    if (!n) return [];

    function isPrefixMatch(prefix, full) {
      if (prefix === full) return true;
      if (!full.startsWith(prefix)) return false;
      const nextCh = full.charAt(prefix.length);
      return nextCh === ' ' || nextCh === ',' || nextCh === ';' || nextCh === ':' || nextCh === '-' || nextCh === "'";
    }

    for (let a = 0; a < answers.length; a += 1) {
      const targetFull = baseNormalize(answers[a] || '');
      if (!targetFull) continue;

      const used = new Array(n).fill(false);
      const chosen = [];
      let nodesVisited = 0;
      const MAX_NODES = 4000;

      function dfs(depth) {
        nodesVisited += 1;
        if (nodesVisited > MAX_NODES) return false;
        if (depth === n) {
          const built = baseNormalize(joinWordTiles(chosen.map(function (t) { return t.text; })));
          return built === targetFull;
        }
        const triedAtDepth = new Set();
        for (let i = 0; i < n; i += 1) {
          if (used[i]) continue;
          const tile = shuffledTiles[i];
          if (triedAtDepth.has(tile.text)) continue;
          triedAtDepth.add(tile.text);

          // Pure terminal punctuation tile (. ? !) only belongs at the end
          const tileNorm = baseNormalize(tile.text);
          if (!tileNorm && /^[.?!]+$/.test(tile.text.trim()) && depth < n - 1) {
            continue;
          }

          chosen.push(tile);
          const partial = baseNormalize(joinWordTiles(chosen.map(function (t) { return t.text; })));
          if (partial && isPrefixMatch(partial, targetFull)) {
            used[i] = true;
            if (dfs(depth + 1)) return true;
            used[i] = false;
          }
          chosen.pop();
        }
        return false;
      }

      if (dfs(0)) {
        return chosen.map(function (t) { return t.id; });
      }
    }

    // Graceful fallback: greedy longest-prefix match against answers[0]
    const fallbackTarget = baseNormalize(answers[0] || '');
    const remaining = shuffledTiles.slice();
    const ordered = [];
    let rest = fallbackTarget;

    while (remaining.length && rest) {
      let bestIdx = -1;
      let bestLen = -1;
      for (let i = 0; i < remaining.length; i += 1) {
        const tNorm = baseNormalize(remaining[i].text);
        if (tNorm && isPrefixMatch(tNorm, rest) && tNorm.length > bestLen) {
          bestLen = tNorm.length;
          bestIdx = i;
        }
      }
      if (bestIdx === -1) break;
      const picked = remaining.splice(bestIdx, 1)[0];
      ordered.push(picked.id);
      const pNorm = baseNormalize(picked.text);
      rest = rest.slice(pNorm.length).replace(/^[\s,;:]+/, '');
    }

    remaining.forEach(function (item) {
      ordered.push(item.id);
    });
    return ordered;
  }

  function autoSizeInput(input) {
    const len = Math.max(8, (input.value || '').length + 3);
    input.style.width = Math.min(34, len) + 'ch';
  }

  function buildFixMistakeAnswers(exercise) {
    const seen = new Set();
    const list = [];

    function addAnswer(str) {
      const clean = String(str || '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        list.push(clean);
      }
    }

    if (Array.isArray(exercise.answers)) {
      exercise.answers.forEach(addAnswer);
    }
    if (exercise.correction) {
      addAnswer(exercise.correction);
    }

    if (exercise.sentence && exercise.mistakePart && exercise.correction) {
      const idx = exercise.sentence.indexOf(exercise.mistakePart);
      if (idx !== -1) {
        const beforeText = exercise.sentence.slice(0, idx).trim();
        const afterText = exercise.sentence.slice(idx + exercise.mistakePart.length).trim();
        const beforeWords = beforeText ? beforeText.split(/\s+/) : [];
        const afterWords = afterText
          ? afterText.split(/\s+/).filter(function (w) { return !/^[.,?!;:]+$/.test(w); })
          : [];
        const sentenceWordCount = exercise.sentence.trim().split(/\s+/).length;

        // Collect all valid replacement phrases (main correction + any short alternative answers)
        const replacements = [exercise.correction];
        if (Array.isArray(exercise.answers)) {
          exercise.answers.forEach(function (ans) {
            const trimmed = String(ans || '').trim();
            if (!trimmed) return;
            const wCount = trimmed.split(/\s+/).length;
            if (wCount <= Math.max(1, sentenceWordCount - 2) && replacements.indexOf(trimmed) === -1) {
              replacements.push(trimmed);
            }
          });
        }

        // Accept any contiguous phrase from the corrected sentence that contains the full correction
        // (e.g. "have been waiting", "I have been waiting", "I've been waiting", or full sentence)
        replacements.forEach(function (rep) {
          for (let b = 0; b <= beforeWords.length; b += 1) {
            const leftPart = beforeWords.slice(b);
            for (let a = 0; a <= afterWords.length; a += 1) {
              const rightPart = afterWords.slice(0, a);
              const phrase = leftPart.concat([rep], rightPart).join(' ');
              addAnswer(phrase);
            }
          }
        });
      }
    }
    return list;
  }

  function buildFixDiffHtml(exercise) {
    if (!exercise.sentence || !exercise.mistakePart || !exercise.correction) {
      const ans = (exercise.answers && exercise.answers[0]) || exercise.correction || '';
      return '<div class="fix-diff-box"><span class="diff-ins">' + escapeHtml(ans) + '</span></div>';
    }
    const idx = exercise.sentence.indexOf(exercise.mistakePart);
    if (idx === -1) {
      return (
        '<div class="fix-diff-box">' +
          '<span class="diff-del">' + escapeHtml(exercise.mistakePart) + '</span>' +
          '<span class="diff-ins">' + escapeHtml(exercise.correction) + '</span>' +
        '</div>'
      );
    }
    const before = exercise.sentence.slice(0, idx);
    const after = exercise.sentence.slice(idx + exercise.mistakePart.length);
    return (
      '<div class="fix-diff-box">' +
        escapeHtml(before) +
        '<span class="diff-del">' + escapeHtml(exercise.mistakePart) + '</span>' +
        '<span class="diff-ins">' + escapeHtml(exercise.correction) + '</span>' +
        escapeHtml(after) +
      '</div>'
    );
  }

  function getTypeLabel(type) {
    return TYPE_LABELS[type] || 'Practice';
  }

  /**
   * Render interactive widget HTML inside `widgetEl` for the given exercise.
   */
  function renderWidget(exercise, widgetEl, callbacks) {
    teardownWidget(widgetEl);
    widgetEl.innerHTML = '';
    const type = exercise.type;
    const onInteraction = (callbacks && callbacks.onInteraction) || function () {};
    widgetEl.setAttribute('data-widget-type', String(type || ''));

    if (type === 'timeline-pick') { renderTimelinePick(exercise, widgetEl, onInteraction); return; }
    if (type === 'match-pairs') { renderMatchPairs(exercise, widgetEl, onInteraction); return; }
    if (type === 'categorize') { renderCategorize(exercise, widgetEl, onInteraction); return; }
    if (type === 'translate') { renderTranslate(exercise, widgetEl, onInteraction); return; }
    if (type === 'speak') { renderSpeak(exercise, widgetEl, onInteraction); return; }

    if (type === 'fill-blank') {
      const prompt = exercise.prompt || '___';
      const parts = prompt.split(/_{2,}/);
      const wrap = document.createElement('div');
      wrap.className = 'fill-blank-sentence';

      parts.forEach(function (part, idx) {
        wrap.appendChild(document.createTextNode(part));
        if (idx < parts.length - 1) {
          const input = document.createElement('input');
          input.type = 'text';
          input.className = 'inline-blank-input';
          input.autocomplete = 'off';
          input.spellcheck = false;
          input.setAttribute('aria-label', 'Fill in blank ' + (idx + 1));
          input.placeholder = 'type here…';
          input.addEventListener('input', function () {
            autoSizeInput(input);
            onInteraction();
          });
          wrap.appendChild(input);
        }
      });

      widgetEl.appendChild(wrap);
      const firstInput = widgetEl.querySelector('input');
      if (firstInput) {
        setTimeout(function () { firstInput.focus(); }, 20);
      }
      return;
    }

    if (type === 'multiple-choice') {
      const prompt = exercise.prompt || '';
      const promptEl = document.createElement('div');
      promptEl.className = 'mc-prompt';

      if (/_{2,}/.test(prompt)) {
        const parts = prompt.split(/_{2,}/);
        parts.forEach(function (part, idx) {
          promptEl.appendChild(document.createTextNode(part));
          if (idx < parts.length - 1) {
            const slot = document.createElement('span');
            slot.className = 'mc-slot';
            slot.textContent = '___';
            promptEl.appendChild(slot);
          }
        });
      } else {
        promptEl.textContent = prompt;
      }

      const optionsWrap = document.createElement('div');
      optionsWrap.className = 'mc-options';

      (exercise.options || []).forEach(function (optText, idx) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'mc-option-btn mc-option';
        btn.setAttribute('data-option-idx', String(idx));
        btn.innerHTML =
          '<span class="mc-keycap">' + (idx + 1) + '</span>' +
          '<span class="mc-option-text">' + escapeHtml(optText) + '</span>';

        btn.addEventListener('click', function () {
          selectMcOption(widgetEl, idx, optText);
          onInteraction();
        });
        optionsWrap.appendChild(btn);
      });

      widgetEl.appendChild(promptEl);
      widgetEl.appendChild(optionsWrap);
      return;
    }

    if (type === 'word-builder') {
      if (exercise.prompt) {
        const p = document.createElement('div');
        p.className = 'wb-prompt';
        p.textContent = exercise.prompt;
        widgetEl.appendChild(p);
      }

      const header = document.createElement('div');
      header.className = 'wb-zone-header';
      header.innerHTML =
        '<span class="wb-zone-label">Your Sentence</span>' +
        '<button type="button" class="wb-clear-btn">Clear</button>';

      const zone = document.createElement('div');
      zone.className = 'wb-answer-zone';
      zone.setAttribute('aria-label', 'Constructed sentence area');

      const bank = document.createElement('div');
      bank.className = 'wb-bank';
      bank.setAttribute('aria-label', 'Word bank');

      const shuffled = shuffleTiles(exercise.tiles || [], exercise.answers || []);
      const state = {
        shuffled: shuffled,
        placedIds: []
      };
      widgetEl._wbState = state;

      function syncWordBuilder() {
        zone.innerHTML = '';
        if (!state.placedIds.length) {
          const ph = document.createElement('span');
          ph.className = 'wb-placeholder';
          ph.textContent = 'Click words below in the correct order…';
          zone.appendChild(ph);
        } else {
          state.placedIds.forEach(function (tileId) {
            const tileObj = state.shuffled.find(function (t) { return t.id === tileId; });
            if (!tileObj) return;
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'wb-tile placed';
            btn.textContent = tileObj.text;
            btn.title = 'Click to remove';
            btn.addEventListener('click', function () {
              const pos = state.placedIds.indexOf(tileId);
              if (pos !== -1) {
                state.placedIds.splice(pos, 1);
                btn.blur();
                syncWordBuilder();
                onInteraction();
              }
            });
            zone.appendChild(btn);
          });
        }

        bank.querySelectorAll('.wb-tile').forEach(function (bankBtn) {
          const id = Number(bankBtn.getAttribute('data-tile-id'));
          bankBtn.classList.toggle('used', state.placedIds.indexOf(id) !== -1);
        });
      }

      shuffled.forEach(function (tileObj) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'wb-tile';
        btn.setAttribute('data-tile-id', String(tileObj.id));
        btn.textContent = tileObj.text;
        btn.addEventListener('click', function () {
          if (state.placedIds.indexOf(tileObj.id) === -1) {
            state.placedIds.push(tileObj.id);
            btn.blur();
            syncWordBuilder();
            onInteraction();
          }
        });
        bank.appendChild(btn);
      });

      header.querySelector('.wb-clear-btn').addEventListener('click', function () {
        state.placedIds = [];
        zone.classList.remove('zone-correct', 'zone-wrong');
        syncWordBuilder();
        onInteraction();
      });

      widgetEl._syncWordBuilder = syncWordBuilder;
      widgetEl.appendChild(header);
      widgetEl.appendChild(zone);
      widgetEl.appendChild(bank);
      syncWordBuilder();
      return;
    }

    if (type === 'fix-mistake') {
      const card = document.createElement('div');
      card.className = 'fix-sentence-card';

      const cardLabel = document.createElement('div');
      cardLabel.className = 'fix-card-label';
      cardLabel.innerHTML = '<span>Sentence with a grammar mistake</span><span>Click words to mark suspect area</span>';
      card.appendChild(cardLabel);

      const tokensWrap = document.createElement('div');
      tokensWrap.className = 'fix-tokens';
      const words = String(exercise.sentence || '').split(/\s+/).filter(Boolean);
      words.forEach(function (word) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'fix-token';
        btn.textContent = word;
        btn.addEventListener('click', function () {
          btn.classList.toggle('marked');
        });
        tokensWrap.appendChild(btn);
      });
      card.appendChild(tokensWrap);

      const diffSlot = document.createElement('div');
      diffSlot.className = 'fix-diff-slot';
      diffSlot.hidden = true;
      card.appendChild(diffSlot);

      const label = document.createElement('label');
      label.className = 'full-text-input-label';
      label.textContent = 'Type the corrected word/phrase OR the full corrected sentence:';

      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'full-text-input';
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.placeholder = 'Enter your correction…';
      input.addEventListener('input', onInteraction);

      widgetEl.appendChild(card);
      widgetEl.appendChild(label);
      widgetEl.appendChild(input);

      setTimeout(function () { input.focus(); }, 20);
      return;
    }

    if (type === 'transform') {
      const sourceCard = document.createElement('div');
      sourceCard.className = 'transform-source-card';

      const sourceText = document.createElement('div');
      sourceText.className = 'transform-source-text';
      sourceText.textContent = exercise.sourceSentence || '';
      sourceCard.appendChild(sourceText);

      if (exercise.sourceSentence) {
        const listenBtn = document.createElement('button');
        listenBtn.type = 'button';
        listenBtn.className = 'btn-audio';
        listenBtn.title = 'Listen to source sentence';
        listenBtn.innerHTML =
          '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' +
            '<path d="M2.5 6v4h2.8l3.7 3V3L5.3 6H2.5z"/>' +
            '<path d="M11.5 5.3a3.8 3.8 0 0 1 0 5.4"/>' +
          '</svg><span>Listen</span>';
        listenBtn.addEventListener('click', function () {
          if (global.SpeechManager) {
            global.SpeechManager.speak(exercise.sourceSentence, listenBtn);
          }
        });
        sourceCard.appendChild(listenBtn);
      }

      const targetPill = document.createElement('div');
      targetPill.className = 'transform-target-pill';
      targetPill.textContent = exercise.targetInstruction || 'Rewrite the sentence';

      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'full-text-input';
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.placeholder = 'Type the transformed sentence…';
      input.addEventListener('input', onInteraction);

      widgetEl.appendChild(sourceCard);
      widgetEl.appendChild(targetPill);
      widgetEl.appendChild(input);

      setTimeout(function () { input.focus(); }, 20);
      return;
    }

    if (type === 'context-cloze') {
      const passage = document.createElement('div');
      passage.className = 'cloze-passage';

      const rawText = exercise.text || '';
      const regex = /\{\{(\d+)\}\}/g;
      let lastIndex = 0;
      let match;

      while ((match = regex.exec(rawText)) !== null) {
        if (match.index > lastIndex) {
          passage.appendChild(document.createTextNode(rawText.slice(lastIndex, match.index)));
        }
        const blankIdx = Number(match[1]);
        const span = document.createElement('span');
        span.className = 'cloze-blank-wrap';

        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'inline-blank-input cloze-input';
        input.setAttribute('data-blank-idx', String(blankIdx));
        input.autocomplete = 'off';
        input.spellcheck = false;
        input.placeholder = '(' + (blankIdx + 1) + ')';
        input.setAttribute('aria-label', 'Blank ' + (blankIdx + 1));
        input.addEventListener('input', function () {
          autoSizeInput(input);
          onInteraction();
        });

        const corrTag = document.createElement('span');
        corrTag.className = 'cloze-correction-tag';
        corrTag.hidden = true;

        span.appendChild(input);
        span.appendChild(corrTag);
        passage.appendChild(span);

        lastIndex = regex.lastIndex;
      }

      if (lastIndex < rawText.length) {
        passage.appendChild(document.createTextNode(rawText.slice(lastIndex)));
      }

      widgetEl.appendChild(passage);
      const firstInput = widgetEl.querySelector('input');
      if (firstInput) {
        setTimeout(function () { firstInput.focus(); }, 20);
      }
    }
  }

  /* ========================================================================
     v9 WIDGETS: timeline-pick, match-pairs, categorize, translate, speak
     ======================================================================== */

  const TIMELINE_DESCRIPTIONS = {
    'past-point': 'Finished action at one point in the past',
    'past-span': 'Action in progress over a period in the past',
    'past-before-past': 'Earlier past action before another past moment',
    'past-habit': 'Repeated action or habit in the past',
    'present-now': 'Action happening right now',
    'present-habit': 'Repeated action: habit, routine or fact',
    'present-span-from-past': 'Started in the past and continues up to now',
    'future-point': 'Action at one point in the future',
    'future-span': 'Action in progress over a period in the future',
    'future-before-point': 'Action completed before a future moment'
  };

  /** Tiny inline SVG timeline (168x40 viewBox) for one of the 10 contract codes. */
  function timelineSvg(code) {
    const NOW = 96;
    let marks = '';
    switch (code) {
      case 'past-point':
        marks = '<circle class="tl-mark" cx="48" cy="24" r="5"/>';
        break;
      case 'past-span':
        marks = '<rect class="tl-span" x="26" y="20" width="48" height="8" rx="4"/>';
        break;
      case 'past-before-past':
        marks = '<circle class="tl-mark" cx="28" cy="24" r="5"/>' +
          '<circle class="tl-ref" cx="66" cy="24" r="4.5"/>' +
          '<path class="tl-arrow" d="M35 13 H58 M54 10 L58 13 L54 16"/>' +
          '<text class="tl-label" x="28" y="11" text-anchor="middle">1</text>' +
          '<text class="tl-label" x="66" y="11" text-anchor="middle">2</text>';
        break;
      case 'past-habit':
        marks = [20, 36, 52, 68].map(function (x) { return '<circle class="tl-mark" cx="' + x + '" cy="24" r="3.4"/>'; }).join('');
        break;
      case 'present-now':
        marks = '<path class="tl-wave" d="M82 24 q3.5 -7 7 0 t7 0 t7 0 t7 0"/>' +
          '<circle class="tl-mark" cx="' + NOW + '" cy="24" r="4"/>';
        break;
      case 'present-habit':
        marks = [18, 38, 58, 78, 114, 134, 152].map(function (x) { return '<circle class="tl-mark" cx="' + x + '" cy="24" r="3.2"/>'; }).join('');
        break;
      case 'present-span-from-past':
        marks = '<rect class="tl-span" x="34" y="20" width="' + (NOW - 34) + '" height="8" rx="4"/>' +
          '<circle class="tl-ref" cx="34" cy="24" r="4.5"/>' +
          '<circle class="tl-mark" cx="' + NOW + '" cy="24" r="4"/>';
        break;
      case 'future-point':
        marks = '<circle class="tl-mark" cx="136" cy="24" r="5"/>';
        break;
      case 'future-span':
        marks = '<rect class="tl-span" x="114" y="20" width="42" height="8" rx="4"/>';
        break;
      case 'future-before-point':
        marks = '<rect class="tl-span tl-span-soft" x="102" y="21" width="28" height="6" rx="3"/>' +
          '<circle class="tl-mark" cx="130" cy="24" r="4.5"/>' +
          '<path class="tl-ref-line" d="M148 12 V32"/>' +
          '<text class="tl-label" x="148" y="10" text-anchor="middle">by</text>';
        break;
      default:
        marks = '';
    }
    const desc = TIMELINE_DESCRIPTIONS[code] || 'Timeline';
    return (
      '<svg class="tl-svg" viewBox="0 0 168 40" width="168" height="40" role="img" aria-label="' + escapeHtml(desc) + '" focusable="false">' +
        '<title>' + escapeHtml(desc) + '</title>' +
        '<path class="tl-axis" d="M6 24 H160 M155 20 L161 24 L155 28"/>' +
        '<path class="tl-now" d="M' + NOW + ' 9 V33"/>' +
        '<text class="tl-now-label" x="' + NOW + '" y="39" text-anchor="middle">now</text>' +
        marks +
      '</svg>'
    );
  }

  function renderPromptWithSlots(prompt, className) {
    const promptEl = document.createElement('div');
    promptEl.className = className;
    const text = String(prompt || '');
    if (/_{2,}/.test(text)) {
      const parts = text.split(/_{2,}/);
      parts.forEach(function (part, idx) {
        promptEl.appendChild(document.createTextNode(part));
        if (idx < parts.length - 1) {
          const slot = document.createElement('span');
          slot.className = 'mc-slot';
          slot.textContent = '___';
          promptEl.appendChild(slot);
        }
      });
    } else {
      promptEl.textContent = text;
    }
    return promptEl;
  }

  function blurIfPointer(evt, el) {
    if (evt && evt.detail > 0 && el && typeof el.blur === 'function') el.blur();
  }

  function renderTimelinePick(exercise, widgetEl, onInteraction) {
    widgetEl.appendChild(renderPromptWithSlots(exercise.prompt, 'mc-prompt'));
    const optionsWrap = document.createElement('div');
    optionsWrap.className = 'mc-options tl-options';
    (exercise.options || []).forEach(function (opt, idx) {
      const label = optionLabel(opt);
      const code = opt && typeof opt === 'object' ? opt.timeline : '';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mc-option-btn mc-option tl-option';
      btn.setAttribute('data-option-idx', String(idx));
      btn.innerHTML =
        '<span class="mc-keycap">' + (idx + 1) + '</span>' +
        '<span class="tl-option-body">' +
          '<span class="mc-option-text">' + escapeHtml(label) + '</span>' +
          timelineSvg(code) +
        '</span>';
      btn.addEventListener('click', function (evt) {
        selectMcOption(widgetEl, idx, label);
        blurIfPointer(evt, btn);
        onInteraction();
      });
      optionsWrap.appendChild(btn);
    });
    widgetEl.appendChild(optionsWrap);
  }

  /* ---------- match-pairs ---------- */

  function shuffledIndexes(n, avoidIdentity) {
    const arr = [];
    for (let i = 0; i < n; i += 1) arr.push(i);
    for (let attempt = 0; attempt < 8; attempt += 1) {
      for (let i = arr.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        const t = arr[i];
        arr[i] = arr[j];
        arr[j] = t;
      }
      if (!avoidIdentity || n < 2 || arr.some(function (v, i) { return v !== i; })) break;
    }
    return arr;
  }

  function pairKey(str) {
    return baseNormalize(str);
  }

  function renderMatchPairs(exercise, widgetEl, onInteraction) {
    const pairs = Array.isArray(exercise.pairs) ? exercise.pairs : [];
    const state = {
      order: shuffledIndexes(pairs.length, true), // right position -> pair index
      links: {},                                   // leftIdx -> right position
      activeLeft: pairs.length ? 0 : null,
      activeRight: null,
      history: [],
      locked: false
    };
    widgetEl._mpState = state;

    if (exercise.prompt) {
      const p = document.createElement('div');
      p.className = 'mp-prompt';
      p.textContent = exercise.prompt;
      widgetEl.appendChild(p);
    }
    const hint = document.createElement('div');
    hint.className = 'widget-help-line';
    hint.textContent = 'Tap an item on the left, then its match on the right. Keys: number of the match.';
    widgetEl.appendChild(hint);

    const board = document.createElement('div');
    board.className = 'mp-board';
    const leftCol = document.createElement('div');
    leftCol.className = 'mp-col mp-col-left';
    leftCol.setAttribute('role', 'group');
    leftCol.setAttribute('aria-label', 'Items to match');
    const rightCol = document.createElement('div');
    rightCol.className = 'mp-col mp-col-right';
    rightCol.setAttribute('role', 'group');
    rightCol.setAttribute('aria-label', 'Possible matches');

    function makeItem(side, idx, text) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mp-item mp-' + side;
      btn.setAttribute('data-side', side);
      btn.setAttribute('data-idx', String(idx));
      btn.innerHTML =
        '<span class="mc-keycap">' + (idx + 1) + '</span>' +
        '<span class="mp-text">' + escapeHtml(text) + '</span>' +
        '<span class="mp-badge" aria-hidden="true"></span>';
      btn.addEventListener('click', function (evt) {
        if (side === 'left') mpClickLeft(widgetEl, idx);
        else mpClickRight(widgetEl, idx);
        blurIfPointer(evt, btn);
        onInteraction();
      });
      return btn;
    }

    pairs.forEach(function (pair, i) {
      leftCol.appendChild(makeItem('left', i, pair && pair.left));
    });
    state.order.forEach(function (pairIdx, pos) {
      rightCol.appendChild(makeItem('right', pos, pairs[pairIdx] && pairs[pairIdx].right));
    });

    board.appendChild(leftCol);
    board.appendChild(rightCol);
    widgetEl.appendChild(board);
    syncMatchPairs(widgetEl);
  }

  function mpLeftForRight(state, pos) {
    const keys = Object.keys(state.links);
    for (let i = 0; i < keys.length; i += 1) {
      if (state.links[keys[i]] === pos) return Number(keys[i]);
    }
    return null;
  }

  function mpNextUnlinked(state, total, from) {
    for (let k = 1; k <= total; k += 1) {
      const i = ((from == null ? -1 : from) + k) % total;
      if (state.links[i] === undefined) return i;
    }
    return null;
  }

  function mpLink(widgetEl, leftIdx, pos) {
    const state = widgetEl._mpState;
    const total = state.order.length;
    const prevLeft = mpLeftForRight(state, pos);
    if (prevLeft !== null) delete state.links[prevLeft];
    state.links[leftIdx] = pos;
    state.history.push(leftIdx);
    state.activeRight = null;
    state.activeLeft = mpNextUnlinked(state, total, leftIdx);
    syncMatchPairs(widgetEl);
  }

  function mpClickLeft(widgetEl, idx) {
    const state = widgetEl._mpState;
    if (!state || state.locked) return;
    clearMatchMarks(widgetEl);
    if (state.activeRight !== null) {
      mpLink(widgetEl, idx, state.activeRight);
      return;
    }
    state.activeLeft = state.activeLeft === idx ? null : idx;
    syncMatchPairs(widgetEl);
  }

  function mpClickRight(widgetEl, pos) {
    const state = widgetEl._mpState;
    if (!state || state.locked) return;
    clearMatchMarks(widgetEl);
    if (state.activeLeft !== null) {
      mpLink(widgetEl, state.activeLeft, pos);
      return;
    }
    const linkedLeft = mpLeftForRight(state, pos);
    if (linkedLeft !== null) {
      // Tap on a connected right item with nothing selected = disconnect it
      delete state.links[linkedLeft];
      state.activeLeft = linkedLeft;
      syncMatchPairs(widgetEl);
      return;
    }
    state.activeRight = state.activeRight === pos ? null : pos;
    syncMatchPairs(widgetEl);
  }

  function clearMatchMarks(widgetEl) {
    widgetEl.querySelectorAll('.mp-correct, .mp-wrong').forEach(function (el) {
      el.classList.remove('mp-correct', 'mp-wrong');
    });
  }

  function syncMatchPairs(widgetEl) {
    const state = widgetEl._mpState;
    if (!state) return;
    widgetEl.querySelectorAll('.mp-left').forEach(function (btn) {
      const i = Number(btn.getAttribute('data-idx'));
      const linked = state.links[i] !== undefined;
      btn.className = btn.className.replace(/\bmp-c\d\b/g, '').replace(/\s+/g, ' ').trim();
      btn.classList.toggle('is-active', state.activeLeft === i);
      btn.classList.toggle('is-linked', linked);
      if (linked) btn.classList.add('mp-c' + (i % 6));
      btn.setAttribute('aria-pressed', String(state.activeLeft === i));
      const badge = btn.querySelector('.mp-badge');
      if (badge) badge.textContent = linked ? '→ ' + (state.links[i] + 1) : '';
    });
    widgetEl.querySelectorAll('.mp-right').forEach(function (btn) {
      const pos = Number(btn.getAttribute('data-idx'));
      const leftIdx = mpLeftForRight(state, pos);
      btn.className = btn.className.replace(/\bmp-c\d\b/g, '').replace(/\s+/g, ' ').trim();
      btn.classList.toggle('is-active', state.activeRight === pos);
      btn.classList.toggle('is-linked', leftIdx !== null);
      btn.classList.toggle('is-awaiting', state.activeLeft !== null);
      if (leftIdx !== null) btn.classList.add('mp-c' + (leftIdx % 6));
      btn.setAttribute('aria-pressed', String(state.activeRight === pos));
      const badge = btn.querySelector('.mp-badge');
      if (badge) badge.textContent = leftIdx !== null ? '← ' + (leftIdx + 1) : '';
    });
  }

  function checkMatchPairs(exercise, widgetEl) {
    const pairs = exercise.pairs || [];
    const state = widgetEl._mpState;
    const correctDisplay = pairs.map(function (p) { return p.left + ' → ' + p.right; }).join(' · ');
    const linkedCount = state ? Object.keys(state.links).length : 0;
    if (!state || linkedCount < pairs.length) {
      return {
        empty: true,
        incomplete: linkedCount > 0,
        isCorrect: false,
        nearTypo: false,
        userDisplay: '',
        correctDisplay: correctDisplay,
        diffHtml: ''
      };
    }
    let allOk = true;
    const userParts = [];
    pairs.forEach(function (pair, i) {
      const pos = state.links[i];
      const chosen = pairs[state.order[pos]] ? pairs[state.order[pos]].right : '';
      const ok = pairKey(chosen) === pairKey(pair.right);
      if (!ok) allOk = false;
      userParts.push(pair.left + ' → ' + chosen);
      const lBtn = widgetEl.querySelector('.mp-left[data-idx="' + i + '"]');
      const rBtn = widgetEl.querySelector('.mp-right[data-idx="' + pos + '"]');
      if (lBtn) lBtn.classList.add(ok ? 'mp-correct' : 'mp-wrong');
      if (rBtn) rBtn.classList.add(ok ? 'mp-correct' : 'mp-wrong');
    });
    state.activeLeft = null;
    state.activeRight = null;
    syncMatchPairs(widgetEl);
    return {
      empty: false,
      isCorrect: allOk,
      nearTypo: false,
      userDisplay: userParts.join(' · '),
      correctDisplay: correctDisplay,
      diffHtml: ''
    };
  }

  function showMatchPairs(exercise, widgetEl) {
    const pairs = exercise.pairs || [];
    const state = widgetEl._mpState;
    if (state) {
      state.links = {};
      const usedPos = {};
      pairs.forEach(function (pair, i) {
        for (let pos = 0; pos < state.order.length; pos += 1) {
          if (!usedPos[pos] && pairKey(pairs[state.order[pos]].right) === pairKey(pair.right)) {
            state.links[i] = pos;
            usedPos[pos] = true;
            break;
          }
        }
      });
      state.activeLeft = null;
      state.activeRight = null;
      syncMatchPairs(widgetEl);
      widgetEl.querySelectorAll('.mp-item').forEach(function (b) { b.classList.add('mp-correct'); });
    }
    return pairs.map(function (p) { return p.left + ' → ' + p.right; }).join(' · ');
  }

  /* ---------- categorize ---------- */

  function renderCategorize(exercise, widgetEl, onInteraction) {
    const items = Array.isArray(exercise.items) ? exercise.items : [];
    const categories = Array.isArray(exercise.categories) ? exercise.categories : [];
    const state = {
      order: shuffledIndexes(items.length, false),
      placement: {},   // itemIdx -> categoryIdx
      active: null,
      history: []
    };
    state.active = state.order.length ? state.order[0] : null;
    widgetEl._catState = state;

    if (exercise.prompt) {
      const p = document.createElement('div');
      p.className = 'cat-prompt';
      p.textContent = exercise.prompt;
      widgetEl.appendChild(p);
    }
    const hint = document.createElement('div');
    hint.className = 'widget-help-line';
    hint.textContent = 'Tap a word, then a group (or drag it). Keys: group number.';
    widgetEl.appendChild(hint);

    const pool = document.createElement('div');
    pool.className = 'cat-pool';
    pool.setAttribute('aria-label', 'Items to sort');
    widgetEl.appendChild(pool);

    const buckets = document.createElement('div');
    buckets.className = 'cat-buckets cat-cols-' + Math.min(3, Math.max(1, categories.length));
    categories.forEach(function (name, cIdx) {
      const bucket = document.createElement('div');
      bucket.className = 'cat-bucket';
      bucket.setAttribute('data-cat-idx', String(cIdx));
      const head = document.createElement('button');
      head.type = 'button';
      head.className = 'cat-bucket-head';
      head.innerHTML = '<span class="mc-keycap">' + (cIdx + 1) + '</span><span class="cat-bucket-name">' + escapeHtml(name) + '</span>';
      head.setAttribute('aria-label', 'Put selected item into ' + name);
      const body = document.createElement('div');
      body.className = 'cat-bucket-body';
      bucket.appendChild(head);
      bucket.appendChild(body);
      bucket.addEventListener('click', function (evt) {
        if (evt.target.closest('.cat-chip')) return;
        if (catPlaceActive(widgetEl, cIdx)) onInteraction();
        blurIfPointer(evt, head);
      });
      bucket.addEventListener('dragover', function (evt) {
        evt.preventDefault();
        bucket.classList.add('is-drop-target');
      });
      bucket.addEventListener('dragleave', function () { bucket.classList.remove('is-drop-target'); });
      bucket.addEventListener('drop', function (evt) {
        evt.preventDefault();
        bucket.classList.remove('is-drop-target');
        const itemIdx = Number(evt.dataTransfer ? evt.dataTransfer.getData('text/plain') : NaN);
        if (!isNaN(itemIdx) && items[itemIdx]) {
          state.active = itemIdx;
          if (catPlaceActive(widgetEl, cIdx)) onInteraction();
        }
      });
      buckets.appendChild(bucket);
    });
    pool.addEventListener('dragover', function (evt) { evt.preventDefault(); });
    pool.addEventListener('drop', function (evt) {
      evt.preventDefault();
      const itemIdx = Number(evt.dataTransfer ? evt.dataTransfer.getData('text/plain') : NaN);
      if (!isNaN(itemIdx) && state.placement[itemIdx] !== undefined) {
        delete state.placement[itemIdx];
        state.active = itemIdx;
        clearCatMarks(widgetEl);
        syncCategorize(widgetEl);
        onInteraction();
      }
    });
    widgetEl.appendChild(buckets);

    widgetEl._catOnInteraction = onInteraction;
    widgetEl._catExercise = exercise;
    syncCategorize(widgetEl);
  }

  function catNextUnplaced(state) {
    for (let k = 0; k < state.order.length; k += 1) {
      if (state.placement[state.order[k]] === undefined) return state.order[k];
    }
    return null;
  }

  function catPlaceActive(widgetEl, cIdx) {
    const state = widgetEl._catState;
    if (!state || state.active === null || state.active === undefined) return false;
    clearCatMarks(widgetEl);
    state.placement[state.active] = cIdx;
    state.history.push(state.active);
    state.active = catNextUnplaced(state);
    syncCategorize(widgetEl);
    return true;
  }

  function clearCatMarks(widgetEl) {
    widgetEl.querySelectorAll('.cat-correct, .cat-wrong').forEach(function (el) {
      el.classList.remove('cat-correct', 'cat-wrong');
    });
  }

  function syncCategorize(widgetEl) {
    const state = widgetEl._catState;
    if (!state) return;
    const items = (widgetEl._catExercise && widgetEl._catExercise.items) || [];
    const pool = widgetEl.querySelector('.cat-pool');
    const bodies = Array.from(widgetEl.querySelectorAll('.cat-bucket-body'));
    if (!pool) return;
    const onInteraction = widgetEl._catOnInteraction || function () {};

    // Preserve validation marks across re-sync
    const marks = {};
    widgetEl.querySelectorAll('.cat-chip').forEach(function (chip) {
      const i = chip.getAttribute('data-item-idx');
      if (chip.classList.contains('cat-correct')) marks[i] = 'cat-correct';
      else if (chip.classList.contains('cat-wrong')) marks[i] = 'cat-wrong';
    });

    pool.innerHTML = '';
    bodies.forEach(function (b) { b.innerHTML = ''; });

    state.order.forEach(function (itemIdx) {
      const item = items[itemIdx];
      if (!item) return;
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'cat-chip';
      chip.draggable = true;
      chip.setAttribute('data-item-idx', String(itemIdx));
      chip.textContent = item.text;
      if (marks[itemIdx]) chip.classList.add(marks[itemIdx]);
      const placed = state.placement[itemIdx];
      chip.classList.toggle('is-active', state.active === itemIdx);
      chip.setAttribute('aria-pressed', String(state.active === itemIdx));
      chip.addEventListener('click', function (evt) {
        clearCatMarks(widgetEl);
        if (state.placement[itemIdx] !== undefined) {
          delete state.placement[itemIdx];
          state.active = itemIdx;
        } else {
          state.active = state.active === itemIdx ? null : itemIdx;
        }
        syncCategorize(widgetEl);
        if (evt && evt.detail > 0) {
          const again = widgetEl.querySelector('.cat-chip[data-item-idx="' + itemIdx + '"]');
          if (again) again.blur();
        }
        onInteraction();
      });
      chip.addEventListener('dragstart', function (evt) {
        if (evt.dataTransfer) {
          evt.dataTransfer.setData('text/plain', String(itemIdx));
          evt.dataTransfer.effectAllowed = 'move';
        }
      });
      if (placed !== undefined && bodies[placed]) {
        bodies[placed].appendChild(chip);
      } else {
        pool.appendChild(chip);
      }
    });

    if (!pool.children.length) {
      const done = document.createElement('span');
      done.className = 'cat-pool-empty';
      done.textContent = 'All items sorted — press Check.';
      pool.appendChild(done);
    }
    widgetEl.querySelectorAll('.cat-bucket').forEach(function (b) {
      b.classList.toggle('is-awaiting', state.active !== null && state.active !== undefined);
    });
  }

  function checkCategorize(exercise, widgetEl) {
    const items = exercise.items || [];
    const categories = exercise.categories || [];
    const state = widgetEl._catState;
    const groupText = function (getCat) {
      return categories.map(function (name, cIdx) {
        const members = items.filter(function (it, i) { return getCat(it, i) === cIdx; })
          .map(function (it) { return it.text; });
        return name + ': ' + (members.length ? members.join(', ') : '—');
      }).join(' | ');
    };
    const correctDisplay = groupText(function (it) { return Number(it.category); });
    const placedCount = state ? Object.keys(state.placement).length : 0;
    if (!state || placedCount < items.length) {
      return {
        empty: true,
        incomplete: placedCount > 0,
        isCorrect: false,
        nearTypo: false,
        userDisplay: '',
        correctDisplay: correctDisplay,
        diffHtml: ''
      };
    }
    let allOk = true;
    items.forEach(function (it, i) {
      const ok = state.placement[i] === Number(it.category);
      if (!ok) allOk = false;
      const chip = widgetEl.querySelector('.cat-chip[data-item-idx="' + i + '"]');
      if (chip) chip.classList.add(ok ? 'cat-correct' : 'cat-wrong');
    });
    return {
      empty: false,
      isCorrect: allOk,
      nearTypo: false,
      userDisplay: groupText(function (it, i) { return state.placement[i]; }),
      correctDisplay: correctDisplay,
      diffHtml: ''
    };
  }

  function showCategorize(exercise, widgetEl) {
    const items = exercise.items || [];
    const state = widgetEl._catState;
    if (state) {
      state.placement = {};
      items.forEach(function (it, i) { state.placement[i] = Number(it.category); });
      state.active = null;
      syncCategorize(widgetEl);
      widgetEl.querySelectorAll('.cat-chip').forEach(function (c) { c.classList.add('cat-correct'); });
    }
    return (exercise.categories || []).map(function (name, cIdx) {
      return name + ': ' + items.filter(function (it) { return Number(it.category) === cIdx; })
        .map(function (it) { return it.text; }).join(', ');
    }).join(' | ');
  }

  /* ---------- translate ---------- */

  function makeListenButton(text, title) {
    const listenBtn = document.createElement('button');
    listenBtn.type = 'button';
    listenBtn.className = 'btn-audio';
    listenBtn.title = title || 'Listen';
    listenBtn.innerHTML =
      '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' +
        '<path d="M2.5 6v4h2.8l3.7 3V3L5.3 6H2.5z"/>' +
        '<path d="M11.5 5.3a3.8 3.8 0 0 1 0 5.4"/>' +
      '</svg><span>Listen</span>';
    listenBtn.addEventListener('click', function () {
      if (global.SpeechManager) global.SpeechManager.speak(text, listenBtn);
    });
    return listenBtn;
  }

  function renderTranslate(exercise, widgetEl, onInteraction) {
    const card = document.createElement('div');
    card.className = 'translate-source-card';
    const flag = document.createElement('span');
    flag.className = 'translate-lang-pill';
    flag.textContent = 'RU → EN';
    const src = document.createElement('div');
    src.className = 'translate-source-text';
    src.lang = 'ru';
    src.textContent = exercise.sourceRu || '';
    card.appendChild(flag);
    card.appendChild(src);

    const label = document.createElement('label');
    label.className = 'full-text-input-label';
    label.textContent = 'Translate into English:';
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'full-text-input translate-input';
    input.lang = 'en';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.setAttribute('autocapitalize', 'sentences');
    input.placeholder = 'Type the English sentence…';
    input.addEventListener('input', onInteraction);
    const inputId = 'translate-input-' + String(exercise.id || 'x').replace(/[^a-zA-Z0-9_-]/g, '');
    input.id = inputId;
    label.setAttribute('for', inputId);

    widgetEl.appendChild(card);
    widgetEl.appendChild(label);
    widgetEl.appendChild(input);
    setTimeout(function () { if (input.isConnected) input.focus(); }, 20);
  }

  /* ---------- speak ---------- */

  const MIC_SVG =
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/>' +
    '</svg>';

  function speechRecognitionAvailable() {
    return Boolean(global.SpeechManager &&
      typeof global.SpeechManager.isRecognitionSupported === 'function' &&
      global.SpeechManager.isRecognitionSupported());
  }

  function renderSpeak(exercise, widgetEl, onInteraction) {
    const supported = speechRecognitionAvailable();
    const state = { supported: supported, listening: false, alts: [], altsFor: null, fromVoice: false, onInteraction: onInteraction };
    widgetEl._speakState = state;

    const card = document.createElement('div');
    card.className = 'speak-card';
    const prompt = document.createElement('div');
    prompt.className = 'speak-prompt';
    prompt.textContent = exercise.prompt || '';
    card.appendChild(prompt);
    if (exercise.audioText) card.appendChild(makeListenButton(exercise.audioText, 'Listen to the model sentence'));
    widgetEl.appendChild(card);

    const controls = document.createElement('div');
    controls.className = 'speak-controls';
    const mic = document.createElement('button');
    mic.type = 'button';
    mic.className = 'speak-mic-btn';
    mic.setAttribute('aria-pressed', 'false');
    mic.innerHTML = MIC_SVG + '<span class="speak-mic-label">Tap to speak</span><kbd class="speak-kbd">M</kbd>';
    mic.addEventListener('click', function (evt) {
      toggleSpeakListening(widgetEl, onInteraction);
      blurIfPointer(evt, mic);
    });
    const live = document.createElement('div');
    live.className = 'speak-live';
    live.setAttribute('aria-live', 'polite');
    live.textContent = supported ? 'Press the microphone and say the sentence.' : '';
    controls.appendChild(mic);
    controls.appendChild(live);
    widgetEl.appendChild(controls);

    const note = document.createElement('div');
    note.className = 'speak-note';
    note.hidden = true;
    widgetEl.appendChild(note);

    const label = document.createElement('label');
    label.className = 'full-text-input-label';
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'full-text-input speak-input';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.placeholder = supported ? 'Your words appear here — edit if needed…' : 'Type the sentence…';
    const inputId = 'speak-input-' + String(exercise.id || 'x').replace(/[^a-zA-Z0-9_-]/g, '');
    input.id = inputId;
    label.setAttribute('for', inputId);
    input.addEventListener('input', function () {
      state.fromVoice = input.value === state.altsFor;
      onInteraction();
    });
    widgetEl.appendChild(label);
    widgetEl.appendChild(input);

    applySpeakSupport(widgetEl, supported, supported ? '' :
      'Speech recognition is not available in this browser — type the sentence instead.');
  }

  function applySpeakSupport(widgetEl, supported, noteText) {
    const state = widgetEl._speakState;
    if (state) state.supported = supported;
    const controls = widgetEl.querySelector('.speak-controls');
    const note = widgetEl.querySelector('.speak-note');
    const label = widgetEl.querySelector('.speak-input') ? widgetEl.querySelector('label.full-text-input-label') : null;
    if (controls) controls.hidden = !supported;
    if (note) {
      note.hidden = !noteText;
      note.textContent = noteText || '';
    }
    if (label) label.textContent = supported ? 'Or type what you said:' : 'Type the sentence:';
  }

  function setMicUi(widgetEl, listening) {
    const mic = widgetEl.querySelector('.speak-mic-btn');
    if (!mic) return;
    mic.classList.toggle('is-listening', listening);
    mic.setAttribute('aria-pressed', String(listening));
    const lbl = mic.querySelector('.speak-mic-label');
    if (lbl) lbl.textContent = listening ? 'Listening… tap to stop' : 'Tap to speak';
  }

  function toggleSpeakListening(widgetEl, onInteraction) {
    const state = widgetEl._speakState;
    if (!state || !state.supported || !global.SpeechManager) return false;
    onInteraction = onInteraction || state.onInteraction;
    const live = widgetEl.querySelector('.speak-live');
    const input = widgetEl.querySelector('.speak-input');
    if (state.listening) {
      global.SpeechManager.stopRecognition();
      return true;
    }
    const handle = global.SpeechManager.startRecognition({
      lang: 'en-US',
      onStart: function () {
        state.listening = true;
        setMicUi(widgetEl, true);
        if (live) live.textContent = 'Listening…';
      },
      onInterim: function (text) {
        if (!widgetEl.isConnected) return;
        if (live) live.textContent = text;
      },
      onFinal: function (alts) {
        if (!widgetEl.isConnected || !alts.length) return;
        state.alts = alts.slice();
        state.altsFor = alts[0];
        state.fromVoice = true;
        if (input) {
          input.value = alts[0];
          input.classList.remove('input-correct', 'input-wrong');
        }
        if (live) live.textContent = '“' + alts[0] + '”';
        if (onInteraction) onInteraction();
      },
      onError: function (code) {
        if (!widgetEl.isConnected) return;
        if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'unsupported') {
          applySpeakSupport(widgetEl, false, 'Microphone is blocked or unavailable — type the sentence instead.');
          if (input) input.focus();
        } else if (live) {
          live.textContent = code === 'no-speech'
            ? 'Didn’t catch that — tap the mic and try again.'
            : 'Recognition error (' + code + ') — try again or type it.';
        }
      },
      onEnd: function () {
        state.listening = false;
        if (widgetEl.isConnected) setMicUi(widgetEl, false);
      }
    });
    return Boolean(handle);
  }

  function checkSpeak(exercise, widgetEl) {
    const state = widgetEl._speakState || {};
    const input = widgetEl.querySelector('.speak-input');
    const val = input ? input.value.trim() : '';
    const answers = exercise.answers || [];
    const correctDisplay = answers[0] || '';
    if (!val) {
      return { empty: true, isCorrect: false, nearTypo: false, userDisplay: '', correctDisplay: correctDisplay, diffHtml: '' };
    }
    const candidates = [val];
    if (state.fromVoice && val === state.altsFor && Array.isArray(state.alts)) {
      state.alts.forEach(function (a) { if (candidates.indexOf(a) === -1) candidates.push(a); });
    }
    const ev = evaluateSpeech(candidates, answers);
    const ok = ev.ok;
    const strippedAnswers = answers.map(stripSpeechPunctuation);
    const nearTypo = !ok && !state.fromVoice && isNearTypo(stripSpeechPunctuation(val), strippedAnswers);
    if (input) input.classList.add(ok ? 'input-correct' : 'input-wrong');
    return withNudge(ev, {
      empty: false,
      isCorrect: ok,
      nearTypo: nearTypo,
      userDisplay: ok ? ev.text : val,
      correctDisplay: correctDisplay,
      diffHtml: !ok ? buildDiffHtml(stripSpeechPunctuation(val), stripSpeechPunctuation(closestAnswer(val, answers))) : ''
    });
  }

  /** Stop any active speech recognition (call on navigation). Safe to call anytime. */
  function stopListening() {
    if (global.SpeechManager && typeof global.SpeechManager.stopRecognition === 'function') {
      global.SpeechManager.stopRecognition();
    }
  }

  function teardownWidget(widgetEl) {
    if (widgetEl._speakState && widgetEl._speakState.listening) stopListening();
    widgetEl._speakState = null;
    widgetEl._mpState = null;
    widgetEl._catState = null;
    widgetEl._catExercise = null;
    widgetEl._catOnInteraction = null;
    widgetEl._mcSelectedIndex = undefined;
  }

  /* ---------- public keyboard helpers ---------- */

  function isNewKeyboardType(type) {
    return NEW_KEYBOARD_TYPES.indexOf(type) !== -1;
  }

  function getWidgetKeys(type) {
    return (WIDGET_KEYS[type] || []).slice();
  }

  /**
   * Number-key selection for multiple-choice, timeline-pick, match-pairs, categorize.
   * `n` is 1-based. Returns true if the key was consumed (caller should preventDefault).
   * Does NOT call onInteraction — the caller handles its own "answer changed" state.
   */
  function selectByNumber(widgetEl, exercise, n) {
    if (!widgetEl || !exercise) return false;
    const num = Number(n);
    if (!(num >= 1 && num <= 9)) return false;
    const idx = num - 1;
    const type = exercise.type;
    if (type === 'multiple-choice' || type === 'timeline-pick') {
      const opts = exercise.options || [];
      if (idx >= opts.length) return false;
      selectMcOption(widgetEl, idx, optionLabel(opts[idx]));
      return true;
    }
    if (type === 'match-pairs') {
      const state = widgetEl._mpState;
      if (!state || idx >= state.order.length) return false;
      if (state.activeLeft !== null) mpClickRight(widgetEl, idx);
      else mpClickLeft(widgetEl, idx);
      return true;
    }
    if (type === 'categorize') {
      const state = widgetEl._catState;
      if (!state || idx >= (exercise.categories || []).length) return false;
      if (state.active === null || state.active === undefined) state.active = catNextUnplaced(state);
      return catPlaceActive(widgetEl, idx);
    }
    return false;
  }

  /** Backspace: undo the last link (match-pairs) or placement (categorize). */
  function undoLast(widgetEl, exercise) {
    if (!widgetEl || !exercise) return false;
    if (exercise.type === 'match-pairs' && widgetEl._mpState) {
      const st = widgetEl._mpState;
      while (st.history.length) {
        const leftIdx = st.history.pop();
        if (st.links[leftIdx] !== undefined) {
          delete st.links[leftIdx];
          st.activeLeft = leftIdx;
          st.activeRight = null;
          clearMatchMarks(widgetEl);
          syncMatchPairs(widgetEl);
          return true;
        }
      }
      return false;
    }
    if (exercise.type === 'categorize' && widgetEl._catState) {
      const st = widgetEl._catState;
      while (st.history.length) {
        const itemIdx = st.history.pop();
        if (st.placement[itemIdx] !== undefined) {
          delete st.placement[itemIdx];
          st.active = itemIdx;
          clearCatMarks(widgetEl);
          syncCategorize(widgetEl);
          return true;
        }
      }
      return false;
    }
    return false;
  }

  /** `M` key for speak exercises. Returns true if handled. */
  function toggleMic(widgetEl, exercise) {
    if (!widgetEl || !exercise || exercise.type !== 'speak') return false;
    return toggleSpeakListening(widgetEl, null);
  }

  function selectMcOption(widgetEl, idx, text) {
    widgetEl.querySelectorAll('.mc-option-btn').forEach(function (btn) {
      const bIdx = Number(btn.getAttribute('data-option-idx'));
      btn.classList.toggle('selected', bIdx === idx);
      btn.classList.remove('opt-correct', 'opt-wrong', 'correct-reveal');
    });
    const slots = Array.from(widgetEl.querySelectorAll('.mc-slot'));
    if (slots.length) {
      const splitParts = slots.length > 1
        ? String(text || '').split(/\s*(?:\/|\.\.\.|…)\s*/).filter(Boolean)
        : [];
      slots.forEach(function (slot, sIdx) {
        slot.textContent = (splitParts.length === slots.length) ? splitParts[sIdx] : text;
        slot.classList.add('filled');
        slot.classList.remove('slot-correct', 'slot-wrong');
      });
    }
    widgetEl._mcSelectedIndex = idx;
  }

  /** Legacy helper kept for app.js: MC + timeline-pick only. Prefer selectByNumber(). */
  function selectMcByNumber(widgetEl, exercise, num1Based) {
    if (!exercise || (exercise.type !== 'multiple-choice' && exercise.type !== 'timeline-pick')) return false;
    return selectByNumber(widgetEl, exercise, num1Based);
  }

  function handleWordBuilderBackspace(widgetEl, exercise) {
    if (!exercise || exercise.type !== 'word-builder' || !widgetEl._wbState) return false;
    if (!widgetEl._wbState.placedIds.length) return false;
    widgetEl._wbState.placedIds.pop();
    if (widgetEl._syncWordBuilder) widgetEl._syncWordBuilder();
    return true;
  }

  /**
   * Type-to-pick keyboard helper for word-builder exercises.
   * Maintains a 700ms typing buffer and clicks/places the first unused tile in `.wb-bank`
   * whose normalized text starts with the buffer. Returns true if a tile was placed.
   */
  function handleWordBuilderTypePick(widgetEl, exercise, keyChar) {
    if (!widgetEl || !exercise || exercise.type !== 'word-builder' || !widgetEl._wbState) {
      return false;
    }
    if (typeof keyChar !== 'string' || keyChar.length !== 1 || !/[a-zA-Z0-9']/.test(keyChar)) {
      return false;
    }

    const bank = widgetEl.querySelector('.wb-bank');
    if (!bank) return false;

    if (wbTypeTimer) {
      clearTimeout(wbTypeTimer);
    }
    const ch = keyChar.toLowerCase();
    wbTypeBuffer += ch;
    wbTypeTimer = setTimeout(function () {
      wbTypeBuffer = '';
      wbTypeTimer = null;
    }, 700);

    const unusedTiles = Array.from(bank.querySelectorAll('.wb-tile:not(.used)'));
    if (!unusedTiles.length) return false;

    function findMatch(prefix) {
      return unusedTiles.find(function (btn) {
        return baseNormalize(btn.textContent).startsWith(prefix);
      });
    }

    let targetBtn = findMatch(wbTypeBuffer);
    if (!targetBtn && wbTypeBuffer.length > 1) {
      wbTypeBuffer = ch;
      targetBtn = findMatch(wbTypeBuffer);
    }

    if (targetBtn) {
      targetBtn.click();
      targetBtn.blur();
      return true;
    }
    return false;
  }

  function clearValidationStyles(widgetEl) {
    widgetEl.querySelectorAll('.input-correct, .input-wrong').forEach(function (el) {
      el.classList.remove('input-correct', 'input-wrong');
    });
    widgetEl.querySelectorAll('.opt-correct, .opt-wrong, .correct-reveal').forEach(function (el) {
      el.classList.remove('opt-correct', 'opt-wrong', 'correct-reveal');
    });
    clearMatchMarks(widgetEl);
    clearCatMarks(widgetEl);
    widgetEl.querySelectorAll('.slot-correct, .slot-wrong').forEach(function (el) {
      el.classList.remove('slot-correct', 'slot-wrong');
    });
    widgetEl.querySelectorAll('.zone-correct, .zone-wrong').forEach(function (el) {
      el.classList.remove('zone-correct', 'zone-wrong');
    });
    widgetEl.querySelectorAll('.cloze-correction-tag').forEach(function (el) {
      el.hidden = true;
      el.textContent = '';
    });
  }

  function withNudge(ev, result) {
    if (ev && ev.nudge && result.isCorrect) {
      result.nudge = ev.nudge;
      result.nudgeWords = ev.nudgeWords || [];
    }
    return result;
  }

  function optionLabel(opt) {
    if (opt && typeof opt === 'object') return String(opt.label == null ? '' : opt.label);
    return String(opt == null ? '' : opt);
  }

  /** Pick the accepted answer closest (by word count + LCS-ish overlap) to the user's text for diffs. */
  function closestAnswer(userText, answers) {
    const list = (answers || []).filter(function (a) { return a != null && String(a).trim(); });
    if (list.length <= 1) return list[0] || '';
    const uWords = baseNormalize(userText).split(' ');
    let best = list[0];
    let bestScore = -Infinity;
    list.forEach(function (ans) {
      const aWords = baseNormalize(ans).split(' ');
      let common = 0;
      aWords.forEach(function (w) { if (uWords.indexOf(w) !== -1) common += 1; });
      const score = common * 2 - Math.abs(aWords.length - uWords.length);
      if (score > bestScore) {
        bestScore = score;
        best = ans;
      }
    });
    return best;
  }

  /**
   * Validate user's current answer in `widgetEl`.
   * Returns { empty, isCorrect, nearTypo, userDisplay, correctDisplay, diffHtml }
   */
  function checkAnswer(exercise, widgetEl) {
    clearValidationStyles(widgetEl);
    const type = exercise.type;

    if (type === 'fill-blank') {
      const inputs = Array.from(widgetEl.querySelectorAll('input'));
      const answers = exercise.answers || [];
      const expectsZero = answers.some(isZeroArticleAnswer);
      const val = inputs.map(function (inp) { return inp.value.trim(); }).join(' ').trim();
      const correctDisplay = answers[0] || '';

      if (!val && !expectsZero) {
        return {
          empty: true,
          isCorrect: false,
          nearTypo: false,
          userDisplay: '',
          correctDisplay: correctDisplay,
          diffHtml: ''
        };
      }
      const ev = evaluateText(val, answers);
      const ok = ev.ok;
      const nearTypo = !ok && isNearTypo(val, answers);
      inputs.forEach(function (inp) {
        inp.classList.add(ok ? 'input-correct' : 'input-wrong');
      });
      return withNudge(ev, {
        empty: false,
        isCorrect: ok,
        nearTypo: nearTypo,
        userDisplay: val,
        correctDisplay: correctDisplay,
        diffHtml: !ok ? buildDiffHtml(val, correctDisplay) : ''
      });
    }

    if (type === 'multiple-choice' || type === 'timeline-pick') {
      const selIdx = widgetEl._mcSelectedIndex;
      const opts = (exercise.options || []).map(optionLabel);
      const correctIdx = Number(exercise.correctIndex);
      const correctDisplay = opts[correctIdx] || '';
      if (selIdx === undefined || selIdx === null) {
        return {
          empty: true,
          isCorrect: false,
          nearTypo: false,
          userDisplay: '',
          correctDisplay: correctDisplay,
          diffHtml: ''
        };
      }
      const ok = selIdx === correctIdx;
      widgetEl.querySelectorAll('.mc-option-btn').forEach(function (btn) {
        const bIdx = Number(btn.getAttribute('data-option-idx'));
        if (bIdx === correctIdx && ok) {
          btn.classList.add('opt-correct');
        } else if (bIdx === selIdx && !ok) {
          btn.classList.add('opt-wrong');
        } else if (bIdx === correctIdx && !ok) {
          btn.classList.add('correct-reveal');
        }
      });
      widgetEl.querySelectorAll('.mc-slot').forEach(function (slot) {
        slot.classList.add(ok ? 'slot-correct' : 'slot-wrong');
      });
      return {
        empty: false,
        isCorrect: ok,
        nearTypo: false,
        userDisplay: opts[selIdx] || '',
        correctDisplay: correctDisplay,
        diffHtml: ''
      };
    }

    if (type === 'word-builder') {
      const state = widgetEl._wbState;
      const zone = widgetEl.querySelector('.wb-answer-zone');
      const answers = exercise.answers || [];
      const correctDisplay = answers[0] || '';
      if (!state || !state.placedIds.length) {
        return {
          empty: true,
          isCorrect: false,
          nearTypo: false,
          userDisplay: '',
          correctDisplay: correctDisplay,
          diffHtml: ''
        };
      }
      const words = state.placedIds.map(function (id) {
        const t = state.shuffled.find(function (item) { return item.id === id; });
        return t ? t.text : '';
      });
      const userSentence = joinWordTiles(words);
      const ok = matchesAnyAnswer(userSentence, answers);
      if (zone) {
        zone.classList.add(ok ? 'zone-correct' : 'zone-wrong');
      }
      return {
        empty: false,
        isCorrect: ok,
        nearTypo: false,
        userDisplay: userSentence,
        correctDisplay: correctDisplay,
        diffHtml: !ok ? buildDiffHtml(userSentence, correctDisplay) : ''
      };
    }

    if (type === 'fix-mistake') {
      const input = widgetEl.querySelector('.full-text-input');
      const val = input ? input.value.trim() : '';
      const accepted = buildFixMistakeAnswers(exercise);
      const display = (exercise.answers && exercise.answers[0]) || exercise.correction || '';
      if (!val) {
        return {
          empty: true,
          isCorrect: false,
          nearTypo: false,
          userDisplay: '',
          correctDisplay: display,
          diffHtml: ''
        };
      }
      const ev = evaluateText(val, accepted);
      const ok = ev.ok;
      const nearTypo = !ok && isNearTypo(val, accepted);
      if (input) {
        input.classList.add(ok ? 'input-correct' : 'input-wrong');
      }
      const diffSlot = widgetEl.querySelector('.fix-diff-slot');
      if (diffSlot) {
        diffSlot.innerHTML = buildFixDiffHtml(exercise);
        diffSlot.hidden = false;
      }
      let diffTarget = display;
      if (exercise.correction) {
        const uLen = val.split(/\s+/).length;
        const cLen = String(exercise.correction).split(/\s+/).length;
        const dLen = String(display).split(/\s+/).length;
        if (Math.abs(uLen - cLen) < Math.abs(uLen - dLen)) {
          diffTarget = exercise.correction;
        }
      }
      return withNudge(ev, {
        empty: false,
        isCorrect: ok,
        nearTypo: nearTypo,
        userDisplay: val,
        correctDisplay: display,
        diffHtml: !ok ? buildDiffHtml(val, diffTarget) : ''
      });
    }

    if (type === 'transform' || type === 'translate') {
      const input = widgetEl.querySelector('.full-text-input');
      const val = input ? input.value.trim() : '';
      const answers = exercise.answers || [];
      const correctDisplay = answers[0] || '';
      if (!val) {
        return {
          empty: true,
          isCorrect: false,
          nearTypo: false,
          userDisplay: '',
          correctDisplay: correctDisplay,
          diffHtml: ''
        };
      }
      const ev = evaluateText(val, answers);
      const ok = ev.ok;
      const nearTypo = !ok && isNearTypo(val, answers);
      if (input) {
        input.classList.add(ok ? 'input-correct' : 'input-wrong');
      }
      return withNudge(ev, {
        empty: false,
        isCorrect: ok,
        nearTypo: nearTypo,
        userDisplay: val,
        correctDisplay: correctDisplay,
        diffHtml: !ok ? buildDiffHtml(val, closestAnswer(val, answers)) : ''
      });
    }

    if (type === 'context-cloze') {
      const blanks = exercise.blanks || [];
      const inputs = Array.from(widgetEl.querySelectorAll('.cloze-input'));
      const anyFilled = inputs.some(function (inp) { return inp.value.trim().length > 0; });
      const allExpectZero = blanks.every(function (b) { return (b.answers || []).some(isZeroArticleAnswer); });
      const correctDisplay = blanks
        .map(function (b, i) { return '(' + (i + 1) + ') ' + ((b.answers && b.answers[0]) || ''); })
        .join(' · ');

      if (!anyFilled && !allExpectZero) {
        return {
          empty: true,
          isCorrect: false,
          nearTypo: false,
          userDisplay: '',
          correctDisplay: correctDisplay,
          diffHtml: ''
        };
      }

      let allOk = true;
      let wrongCount = 0;
      let typoCount = 0;
      const userParts = [];
      const nudgeWords = [];

      inputs.forEach(function (inp) {
        const idx = Number(inp.getAttribute('data-blank-idx'));
        const blankDef = blanks[idx] || { answers: [] };
        const blankAnswers = blankDef.answers || [];
        const ev = evaluateText(inp.value, blankAnswers);
        const ok = ev.ok || (blankAnswers.some(isZeroArticleAnswer) && isZeroArticleAnswer(inp.value));
        if (ev.nudge) {
          ev.nudgeWords.forEach(function (w) { if (nudgeWords.indexOf(w) === -1) nudgeWords.push(w); });
        }
        userParts.push('(' + (idx + 1) + ') ' + inp.value.trim());
        inp.classList.add(ok ? 'input-correct' : 'input-wrong');
        const corrTag = inp.parentElement ? inp.parentElement.querySelector('.cloze-correction-tag') : null;
        if (!ok) {
          allOk = false;
          wrongCount += 1;
          if (isNearTypo(inp.value, blankAnswers)) {
            typoCount += 1;
          }
          if (corrTag && blankAnswers.length) {
            corrTag.textContent = blankAnswers[0];
            corrTag.hidden = false;
          }
        }
      });

      return withNudge(allOk && nudgeWords.length ? { nudge: 'apostrophe', nudgeWords: nudgeWords } : {}, {
        empty: false,
        isCorrect: allOk,
        nearTypo: !allOk && wrongCount > 0 && typoCount === wrongCount,
        userDisplay: userParts.join(' · '),
        correctDisplay: correctDisplay,
        diffHtml: ''
      });
    }

    if (type === 'match-pairs') return checkMatchPairs(exercise, widgetEl);
    if (type === 'categorize') return checkCategorize(exercise, widgetEl);
    if (type === 'speak') return checkSpeak(exercise, widgetEl);

    return {
      empty: true,
      isCorrect: false,
      nearTypo: false,
      userDisplay: '',
      correctDisplay: '',
      diffHtml: ''
    };
  }

  /**
   * Populate the correct answer visually into `widgetEl`.
   * Returns `correctDisplay` string.
   */
  function showAnswer(exercise, widgetEl) {
    clearValidationStyles(widgetEl);
    const type = exercise.type;

    if (type === 'fill-blank') {
      const ans = (exercise.answers && exercise.answers[0]) || '';
      const inputs = Array.from(widgetEl.querySelectorAll('input'));
      if (inputs.length === 1) {
        inputs[0].value = ans;
        autoSizeInput(inputs[0]);
        inputs[0].classList.add('input-correct');
      } else {
        const parts = ans.split(/\s+/);
        inputs.forEach(function (inp, i) {
          inp.value = parts[i] || ans;
          autoSizeInput(inp);
          inp.classList.add('input-correct');
        });
      }
      return ans;
    }

    if (type === 'multiple-choice' || type === 'timeline-pick') {
      const correctIdx = Number(exercise.correctIndex);
      const opts = (exercise.options || []).map(optionLabel);
      const ans = opts[correctIdx] || '';
      selectMcOption(widgetEl, correctIdx, ans);
      const correctBtn = widgetEl.querySelector('.mc-option-btn[data-option-idx="' + correctIdx + '"]');
      if (correctBtn) correctBtn.classList.add('opt-correct', 'correct-reveal');
      widgetEl.querySelectorAll('.mc-slot').forEach(function (slot) {
        slot.classList.add('slot-correct');
      });
      return ans;
    }

    if (type === 'word-builder') {
      const state = widgetEl._wbState;
      const answers = exercise.answers || [];
      const ans = answers[0] || '';
      if (state) {
        state.placedIds = findTileOrderForAnswer(state.shuffled, answers);
        if (widgetEl._syncWordBuilder) widgetEl._syncWordBuilder();
        const zone = widgetEl.querySelector('.wb-answer-zone');
        if (zone) zone.classList.add('zone-correct');
      }
      return ans;
    }

    if (type === 'fix-mistake') {
      const ans = (exercise.answers && exercise.answers[0]) || exercise.correction || '';
      const input = widgetEl.querySelector('.full-text-input');
      if (input) {
        input.value = ans;
        input.classList.add('input-correct');
      }
      const diffSlot = widgetEl.querySelector('.fix-diff-slot');
      if (diffSlot) {
        diffSlot.innerHTML = buildFixDiffHtml(exercise);
        diffSlot.hidden = false;
      }
      return ans;
    }

    if (type === 'match-pairs') return showMatchPairs(exercise, widgetEl);
    if (type === 'categorize') return showCategorize(exercise, widgetEl);

    if (type === 'transform' || type === 'translate' || type === 'speak') {
      if (type === 'speak') stopListening();
      const ans = (exercise.answers && exercise.answers[0]) || '';
      const input = widgetEl.querySelector('.full-text-input');
      if (input) {
        input.value = ans;
        input.classList.add('input-correct');
      }
      return ans;
    }

    if (type === 'context-cloze') {
      const blanks = exercise.blanks || [];
      widgetEl.querySelectorAll('.cloze-input').forEach(function (inp) {
        const idx = Number(inp.getAttribute('data-blank-idx'));
        const ans = (blanks[idx] && blanks[idx].answers && blanks[idx].answers[0]) || '';
        inp.value = ans;
        autoSizeInput(inp);
        inp.classList.add('input-correct');
      });
      return blanks.map(function (b, i) { return '(' + (i + 1) + ') ' + ((b.answers && b.answers[0]) || ''); }).join(' · ');
    }

    return '';
  }

  global.ExerciseEngine = {
    getTypeLabel: getTypeLabel,
    baseNormalize: baseNormalize,
    matchesAnyAnswer: matchesAnyAnswer,
    compareStrings: compareStrings,
    buildDiffHtml: buildDiffHtml,
    isNearTypo: isNearTypo,
    renderWidget: renderWidget,
    checkAnswer: checkAnswer,
    showAnswer: showAnswer,
    selectMcByNumber: selectMcByNumber,
    handleWordBuilderBackspace: handleWordBuilderBackspace,
    handleWordBuilderTypePick: handleWordBuilderTypePick,

    // v9 additions
    evaluateText: evaluateText,
    evaluateSpeech: evaluateSpeech,
    repairApostrophes: repairApostrophes,
    timelineSvg: timelineSvg,
    TIMELINE_CODES: Object.keys(TIMELINE_DESCRIPTIONS),
    selectByNumber: selectByNumber,
    undoLast: undoLast,
    toggleMic: toggleMic,
    stopListening: stopListening,
    isNewKeyboardType: isNewKeyboardType,
    getWidgetKeys: getWidgetKeys
  };
})(window);
