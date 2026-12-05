/**
 * js/exercises.js
 * Rendering, smart validation, answer normalization, LCS word diff, near-typo detection,
 * type-to-pick word builder, and state helpers for all 6 English Grammar Academy exercise types:
 *   1. fill-blank
 *   2. multiple-choice
 *   3. word-builder
 *   4. fix-mistake
 *   5. transform
 *   6. context-cloze
 */
(function (global) {
  'use strict';

  const TYPE_LABELS = {
    'fill-blank': 'Fill in the Blank',
    'multiple-choice': 'Multiple Choice',
    'word-builder': 'Word Builder',
    'fix-mistake': 'Fix the Mistake',
    'transform': 'Sentence Transform',
    'context-cloze': 'Context Cloze'
  };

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
    const isCorrect = matchesAnyAnswer(userText, list);
    const nearTypo = !isCorrect && isNearTypo(userText, list);
    return { isCorrect: isCorrect, nearTypo: nearTypo };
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
    widgetEl.innerHTML = '';
    const type = exercise.type;
    const onInteraction = (callbacks && callbacks.onInteraction) || function () {};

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
        btn.className = 'mc-option-btn';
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

  function selectMcOption(widgetEl, idx, text) {
    widgetEl.querySelectorAll('.mc-option-btn').forEach(function (btn) {
      const bIdx = Number(btn.getAttribute('data-option-idx'));
      btn.classList.toggle('selected', bIdx === idx);
      btn.classList.remove('opt-correct', 'opt-wrong');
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

  function selectMcByNumber(widgetEl, exercise, num1Based) {
    if (!exercise || exercise.type !== 'multiple-choice') return false;
    const idx = num1Based - 1;
    const opts = exercise.options || [];
    if (idx < 0 || idx >= opts.length) return false;
    selectMcOption(widgetEl, idx, opts[idx]);
    return true;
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
    widgetEl.querySelectorAll('.opt-correct, .opt-wrong').forEach(function (el) {
      el.classList.remove('opt-correct', 'opt-wrong');
    });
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
      const ok = matchesAnyAnswer(val, answers);
      const nearTypo = !ok && isNearTypo(val, answers);
      inputs.forEach(function (inp) {
        inp.classList.add(ok ? 'input-correct' : 'input-wrong');
      });
      return {
        empty: false,
        isCorrect: ok,
        nearTypo: nearTypo,
        userDisplay: val,
        correctDisplay: correctDisplay,
        diffHtml: !ok ? buildDiffHtml(val, correctDisplay) : ''
      };
    }

    if (type === 'multiple-choice') {
      const selIdx = widgetEl._mcSelectedIndex;
      const opts = exercise.options || [];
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
      const ok = matchesAnyAnswer(val, accepted);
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
      return {
        empty: false,
        isCorrect: ok,
        nearTypo: nearTypo,
        userDisplay: val,
        correctDisplay: display,
        diffHtml: !ok ? buildDiffHtml(val, diffTarget) : ''
      };
    }

    if (type === 'transform') {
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
      const ok = matchesAnyAnswer(val, answers);
      const nearTypo = !ok && isNearTypo(val, answers);
      if (input) {
        input.classList.add(ok ? 'input-correct' : 'input-wrong');
      }
      return {
        empty: false,
        isCorrect: ok,
        nearTypo: nearTypo,
        userDisplay: val,
        correctDisplay: correctDisplay,
        diffHtml: !ok ? buildDiffHtml(val, correctDisplay) : ''
      };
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

      inputs.forEach(function (inp) {
        const idx = Number(inp.getAttribute('data-blank-idx'));
        const blankDef = blanks[idx] || { answers: [] };
        const blankAnswers = blankDef.answers || [];
        const ok = matchesAnyAnswer(inp.value, blankAnswers);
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

      return {
        empty: false,
        isCorrect: allOk,
        nearTypo: !allOk && wrongCount > 0 && typoCount === wrongCount,
        userDisplay: userParts.join(' · '),
        correctDisplay: correctDisplay,
        diffHtml: ''
      };
    }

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

    if (type === 'multiple-choice') {
      const correctIdx = Number(exercise.correctIndex);
      const opts = exercise.options || [];
      const ans = opts[correctIdx] || '';
      selectMcOption(widgetEl, correctIdx, ans);
      const correctBtn = widgetEl.querySelector('.mc-option-btn[data-option-idx="' + correctIdx + '"]');
      if (correctBtn) correctBtn.classList.add('opt-correct');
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

    if (type === 'transform') {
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
    handleWordBuilderTypePick: handleWordBuilderTypePick
  };
})(window);
