/**
 * js/markdown.js
 * Zero-dependency, XSS-safe Markdown parser tailored for English Grammar Academy rules.
 * Supports: headings (#..####) with deterministic sec-<slug> IDs, extractHeadings(),
 * fenced code blocks, tables, blockquotes, nested lists, multi-line ❌ / ✅ mistake pairs,
 * horizontal rules, CommonMark-safe nested bold/italic emphasis, links, and
 * click-to-hear example speaker buttons.
 */
(function (global) {
  'use strict';

  const SPEAKER_SVG =
    '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M2.5 6v4h2.8l3.7 3V3L5.3 6H2.5z"/>' +
      '<path d="M11.5 5.3a3.8 3.8 0 0 1 0 5.4"/>' +
    '</svg>';

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function decodeBasicEntities(str) {
    return String(str || '')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
  }

  function sanitizeUrl(url) {
    const trimmed = String(url || '').trim();
    if (/^(https?:\/\/|#|\/|\.\.?\/)/i.test(trimmed)) {
      return trimmed.replace(/"/g, '%22');
    }
    return '#';
  }

  function stripInlineMarkdown(raw) {
    return String(raw || '')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/~~([^~]+)~~/g, '$1')
      .replace(/[*_]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  const CYR_MAP = {
    'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'е': 'e', 'ё': 'e',
    'ж': 'zh', 'з': 'z', 'и': 'i', 'й': 'y', 'к': 'k', 'л': 'l', 'м': 'm',
    'н': 'n', 'о': 'o', 'п': 'p', 'р': 'r', 'с': 's', 'т': 't', 'у': 'u',
    'ф': 'f', 'х': 'h', 'ц': 'ts', 'ч': 'ch', 'ш': 'sh', 'щ': 'sch', 'ъ': '',
    'ы': 'y', 'ь': '', 'э': 'e', 'ю': 'yu', 'я': 'ya'
  };

  function makeSlug(rawHeading, usedCounts) {
    const plain = stripInlineMarkdown(rawHeading).toLowerCase().replace(/[а-яё]/g, function (ch) {
      return CYR_MAP[ch] !== undefined ? CYR_MAP[ch] : ch;
    });
    let slug = plain
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    if (!slug) slug = 'section';
    const baseId = 'sec-' + slug;
    if (!usedCounts) return baseId;
    const count = (usedCounts[baseId] || 0) + 1;
    usedCounts[baseId] = count;
    return count === 1 ? baseId : (baseId + '-' + count);
  }

  /**
   * Extract deterministic H2/H3 heading anchors for TOC / jump navigation.
   * Returns [{ id, level, text }]
   */
  function extractHeadings(markdown) {
    if (!markdown) return [];
    const lines = String(markdown).replace(/\r\n?/g, '\n').split('\n');
    const headings = [];
    const usedCounts = Object.create(null);
    let inFence = false;

    for (let i = 0; i < lines.length; i += 1) {
      const trimmed = lines[i].trim();
      if (trimmed.startsWith('```')) {
        inFence = !inFence;
        continue;
      }
      if (inFence) continue;
      const m = trimmed.match(/^(#{2,3})\s+(.+)$/);
      if (m) {
        const level = m[1].length;
        const content = m[2].replace(/\s+#+\s*$/, '');
        headings.push({
          id: makeSlug(content, usedCounts),
          level: level,
          text: stripInlineMarkdown(content)
        });
      }
    }
    return headings;
  }

  function isWhitespaceChar(ch) {
    return !ch || /\s/.test(ch);
  }

  function isPunctContextBefore(str, idx) {
    if (idx <= 0) return false;
    const ch = str.charAt(idx - 1);
    if (/[.,;:!?'"()\[\]{}\-\u2013\u2014\/\\<>]/.test(ch)) return true;
    const slice = str.slice(Math.max(0, idx - 6), idx);
    return /(&quot;|&#39;|&lt;|&gt;)$/.test(slice);
  }

  function isPunctContextAfter(str, idx) {
    if (idx >= str.length) return false;
    const ch = str.charAt(idx);
    if (ch === "'" && /[a-zA-Z]/.test(str.charAt(idx + 1))) return false;
    if (/[.,;:!?'"()\[\]{}\-\u2013\u2014\/\\<>]/.test(ch)) return true;
    const slice = str.slice(idx, idx + 6);
    if (/^&#39;[a-zA-Z]/.test(slice)) return false;
    return /^(&quot;|&#39;|&lt;|&gt;)/.test(slice);
  }

  /**
   * CommonMark-style delimiter-run emphasis parser for * and _.
   * Guarantees zero crossed/misnested <strong>/<em> tags even on complex
   * patterns like ***Who else** is coming to dinner?* or **Verb *to be***.
   */
  function parseEmphasis(escapedText) {
    const tokens = [];
    let i = 0;
    const len = escapedText.length;

    while (i < len) {
      const ch = escapedText.charAt(i);
      if (ch === '*' || ch === '_') {
        const start = i;
        while (i < len && escapedText.charAt(i) === ch) {
          i += 1;
        }
        const count = i - start;
        const beforeCh = start > 0 ? escapedText.charAt(start - 1) : '';
        const afterCh = i < len ? escapedText.charAt(i) : '';

        const beforeSpace = isWhitespaceChar(beforeCh);
        const afterSpace = isWhitespaceChar(afterCh);
        const beforePunct = isPunctContextBefore(escapedText, start);
        const afterPunct = isPunctContextAfter(escapedText, i);

        const leftFlanking = !afterSpace && (!afterPunct || beforeSpace || beforePunct);
        const rightFlanking = !beforeSpace && (!beforePunct || afterSpace || afterPunct);

        let canOpen;
        let canClose;
        if (ch === '_') {
          canOpen = leftFlanking && (!rightFlanking || beforePunct);
          canClose = rightFlanking && (!leftFlanking || afterPunct);
        } else {
          canOpen = leftFlanking || (count === 2 && !afterSpace && /^[^\s*]+\*\*/.test(escapedText.slice(i)));
          canClose = rightFlanking;
        }

        tokens.push({
          type: 'delim',
          char: ch,
          count: count,
          origCount: count,
          canOpen: canOpen,
          canClose: canClose,
          openTags: [],
          closeTags: []
        });
      } else {
        const start = i;
        while (i < len && escapedText.charAt(i) !== '*' && escapedText.charAt(i) !== '_') {
          i += 1;
        }
        tokens.push({
          type: 'text',
          value: escapedText.slice(start, i)
        });
      }
    }

    // Match closing delimiters left-to-right against nearest valid opener
    for (let c = 0; c < tokens.length; c += 1) {
      const closer = tokens[c];
      if (closer.type !== 'delim' || !closer.canClose || closer.count <= 0) continue;

      while (closer.count > 0) {
        let openerIdx = -1;
        for (let o = c - 1; o >= 0; o -= 1) {
          const cand = tokens[o];
          if (cand.type === 'delim' && cand.char === closer.char && cand.canOpen && cand.count > 0) {
            if (
              (cand.canClose || closer.canOpen) &&
              (cand.origCount + closer.origCount) % 3 === 0 &&
              (cand.origCount % 3 !== 0 || closer.origCount % 3 !== 0)
            ) {
              continue;
            }
            openerIdx = o;
            break;
          }
        }
        if (openerIdx === -1) break;

        const opener = tokens[openerIdx];
        const use = (opener.count >= 2 && closer.count >= 2) ? 2 : 1;
        const tag = use === 2 ? 'strong' : 'em';

        opener.count -= use;
        closer.count -= use;

        // Inner wrap sits closer to the content:
        // opener emits remaining text first, then openTags (LIFO: outer -> inner)
        // closer emits closeTags (FIFO: inner -> outer), then remaining text
        opener.openTags.unshift('<' + tag + '>');
        closer.closeTags.push('</' + tag + '>');

        // Neutralize any unmatched delimiters strictly between opener and closer
        // so tags can NEVER cross or misnest.
        for (let k = openerIdx + 1; k < c; k += 1) {
          if (tokens[k].type === 'delim' && tokens[k].count > 0) {
            tokens[k].canOpen = false;
            tokens[k].canClose = false;
          }
        }
      }
    }

    let out = '';
    for (let t = 0; t < tokens.length; t += 1) {
      const tok = tokens[t];
      if (tok.type === 'text') {
        out += tok.value;
      } else {
        const leftover = tok.count > 0 ? tok.char.repeat(tok.count) : '';
        // If a delimiter acted as both closer and opener, closeTags close earlier spans,
        // leftover sits outside, openTags open later spans.
        out += tok.closeTags.join('') + leftover + tok.openTags.join('');
      }
    }
    return out;
  }

  function formatInline(rawText) {
    const codeTokens = [];
    const linkTokens = [];
    let text = escapeHtml(rawText);

    // 1. Protect inline code spans
    text = text.replace(/`([^`]+)`/g, function (_, code) {
      const idx = codeTokens.length;
      codeTokens.push('<code>' + code + '</code>');
      return '\u0000CODE' + idx + '\u0000';
    });

    // 2. Protect safe links [label](url), formatting emphasis inside label safely
    text = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, function (_, label, url) {
      const safe = sanitizeUrl(decodeBasicEntities(url));
      const isExt = /^https?:\/\//i.test(safe);
      const targetAttr = isExt ? ' target="_blank" rel="noopener noreferrer"' : '';
      const formattedLabel = parseEmphasis(label.replace(/~~([^~]+)~~/g, '<del>$1</del>'));
      const idx = linkTokens.length;
      linkTokens.push('<a href="' + escapeHtml(safe) + '"' + targetAttr + '>' + formattedLabel + '</a>');
      return '\u0000LINK' + idx + '\u0000';
    });

    // 3. Strikethrough (~~text~~)
    text = text.replace(/~~([^~]+)~~/g, '<del>$1</del>');

    // 4. Nested bold / italic emphasis via delimiter-run parser
    text = parseEmphasis(text);

    // 5. Restore protected links and inline code spans
    text = text.replace(/\u0000LINK(\d+)\u0000/g, function (_, idx) {
      return linkTokens[Number(idx)] || '';
    });
    text = text.replace(/\u0000CODE(\d+)\u0000/g, function (_, idx) {
      return codeTokens[Number(idx)] || '';
    });

    return text;
  }

  /**
   * Append compact click-to-hear speaker buttons after italicized example sentences
   * (>= 18 chars ending in . / ? / !) inside safe HTML (never called on ❌ wrong text).
   */
  function attachSpeakButtons(html) {
    if (!html || html.indexOf('<em>') === -1) return html;
    return html.replace(/<em>([\s\S]*?)<\/em>/g, function (full, inner, offset, source) {
      // Skip counter-examples explicitly preceded by "NOT " or "НЕ "
      const before = source.slice(Math.max(0, offset - 14), offset);
      if (/(?:\bNOT|НЕ)\s+$/i.test(before)) {
        return full;
      }
      const plain = decodeBasicEntities(inner.replace(/<[^>]+>/g, ''))
        .replace(/\s+/g, ' ')
        .trim();
      // Only attach English TTS speaker buttons to English example sentences (skip Cyrillic prose)
      if (/[а-яё]/i.test(plain)) {
        return full;
      }
      if (plain.length < 18 || !/[.?!]["”']?$/.test(plain)) {
        return full;
      }
      const btn =
        '<button type="button" class="md-speak-btn" data-speak="' + escapeHtml(plain) +
        '" title="Listen to example" aria-label="Listen to example">' +
        SPEAKER_SVG +
        '</button>';
      return full + btn;
    });
  }

  /**
   * Wrap a ✅ segment in <span class="md-good">...</span>, stopping cleanly before
   * explanatory notes after " — " or trailing parenthetical explanations like "(Never ...)".
   */
  function wrapGoodSegment(rightHtml, withSpeak) {
    let goodPart = rightHtml;
    let notePart = '';

    // Case A: ✅ contains italicized example(s) followed by " — explanation" or "(Note...)"
    const emSplit = rightHtml.match(/^(✅[\s\S]*<\/em>)(\s*(?:—\s[\s\S]*|\((?!or\b)[\s\S]*))$/);
    if (emSplit) {
      goodPart = emSplit[1];
      notePart = emSplit[2];
    } else {
      // Case B: Plain text ✅ followed by " — explanation" or trailing parenthetical note
      const plainSplit = rightHtml.match(/^(✅(?:(?!\s+—\s|\s+\((?!or\b)).)*)([\s\S]*)$/);
      if (plainSplit && plainSplit[1]) {
        goodPart = plainSplit[1];
        notePart = plainSplit[2] || '';
      }
    }

    const finalGood = withSpeak ? attachSpeakButtons(goodPart) : goodPart;
    return '<span class="md-good">' + finalGood + '</span>' + notePart;
  }

  /**
   * Detect ❌ / ✅ mistake markers on a line and return CSS class + enhanced HTML.
   * When `allowSpeak` is true, attaches click-to-hear buttons to safe example sentences
   * (never on ❌ wrong sentences).
   */
  function decorateMistakeLine(rawLine, allowSpeak) {
    const hasWrong = rawLine.indexOf('❌') !== -1;
    const hasRight = rawLine.indexOf('✅') !== -1;

    if (hasWrong && hasRight) {
      const html = formatInline(rawLine);
      const rightIdx = html.indexOf('✅');
      let beforeRight = html.slice(0, rightIdx);
      const fromRight = html.slice(rightIdx);

      // Exclude both → and ASCII -> (escaped as -&gt;) from .md-bad
      beforeRight = beforeRight.replace(
        /(❌(?:(?!\s*(?:→|-&gt;|\n)).)*)/g,
        '<span class="md-bad">$1</span>'
      );

      const goodWrapped = wrapGoodSegment(fromRight, Boolean(allowSpeak));
      return { className: 'md-mistake-pair', html: beforeRight + goodWrapped };
    }
    if (hasWrong) {
      // Never attach speak buttons to ❌ wrong sentences
      return { className: 'md-mistake-wrong', html: formatInline(rawLine) };
    }
    if (hasRight) {
      const html = formatInline(rawLine);
      return {
        className: 'md-mistake-right',
        html: allowSpeak ? attachSpeakButtons(html) : html
      };
    }
    const html = formatInline(rawLine);
    return {
      className: '',
      html: allowSpeak ? attachSpeakButtons(html) : html
    };
  }

  function getIndent(line) {
    let count = 0;
    for (let i = 0; i < line.length; i += 1) {
      const c = line.charAt(i);
      if (c === ' ') count += 1;
      else if (c === '\t') count += 2;
      else break;
    }
    return count;
  }

  function matchListItem(line) {
    const indent = getIndent(line);
    const rest = line.trim();
    const ulMatch = rest.match(/^[-*+]\s+(.+)$/);
    if (ulMatch) {
      return { indent: indent, ordered: false, startNum: 1, text: ulMatch[1] };
    }
    const olMatch = rest.match(/^(\d+)\.\s+(.+)$/);
    if (olMatch) {
      return { indent: indent, ordered: true, startNum: parseInt(olMatch[1], 10), text: olMatch[2] };
    }
    return null;
  }

  function splitTableRow(line) {
    let trimmed = line.trim();
    if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
    if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
    return trimmed.split('|').map(function (cell) {
      return cell.trim();
    });
  }

  function isTableSeparator(line) {
    const trimmed = line.trim();
    if (!trimmed.includes('|')) return false;
    const cells = splitTableRow(trimmed);
    return cells.length > 0 && cells.every(function (cell) {
      return /^:?-{2,}:?$/.test(cell);
    });
  }

  function getTableAlignments(sepLine) {
    return splitTableRow(sepLine).map(function (cell) {
      const left = cell.startsWith(':');
      const right = cell.endsWith(':');
      if (left && right) return 'center';
      if (right) return 'right';
      return 'left';
    });
  }

  function isBlockStart(lines, index) {
    const line = lines[index];
    if (!line || !line.trim()) return true;
    const t = line.trim();
    if (/^```/.test(t)) return true;
    if (/^#{1,4}\s+/.test(t)) return true;
    if (/^(\*{3,}|-{3,}|_{3,})$/.test(t)) return true;
    if (/^>\s?/.test(t)) return true;
    if (/^[-*+]\s+/.test(t)) return true;
    if (/^\d+\.\s+/.test(t)) return true;
    if (t.includes('|') && index + 1 < lines.length && isTableSeparator(lines[index + 1])) {
      return true;
    }
    return false;
  }

  /**
   * Parse an unordered or ordered list starting at `startIndex`, supporting:
   * - Multi-line ❌ / ✅ mistake pairs grouped inside <li class="md-mistake-pair">
   * - Indented continuation lines inside the same <li>
   * - Nested <ul> / <ol> sub-lists inside parent <li>
   */
  function parseList(lines, startIndex) {
    const first = matchListItem(lines[startIndex]);
    if (!first) return { html: '', nextIndex: startIndex };

    const baseIndent = first.indent;
    const ordered = first.ordered;
    const startNum = first.startNum;
    const items = [];
    let i = startIndex;

    while (i < lines.length) {
      // Look past blank lines to see if the same list continues (e.g. numbered items with sub-lists)
      let look = i;
      while (look < lines.length && !lines[look].trim()) {
        look += 1;
      }
      if (look >= lines.length) break;

      const item = matchListItem(lines[look]);
      if (!item || item.indent !== baseIndent || item.ordered !== ordered) {
        break;
      }

      i = look + 1;
      const continuations = [];
      const nestedBlocks = [];

      // Collect indented continuation lines and nested sub-lists belonging to this <li>
      while (i < lines.length) {
        if (!lines[i].trim()) {
          // Peek ahead: if next non-blank line is strictly more indented, stay inside this <li>
          let peek = i + 1;
          while (peek < lines.length && !lines[peek].trim()) peek += 1;
          if (peek < lines.length && getIndent(lines[peek]) > baseIndent) {
            i = peek;
            continue;
          }
          break;
        }

        const currIndent = getIndent(lines[i]);
        if (currIndent <= baseIndent) break;

        const subItem = matchListItem(lines[i]);
        if (subItem) {
          const sub = parseList(lines, i);
          nestedBlocks.push(sub.html);
          i = sub.nextIndex;
        } else {
          continuations.push(lines[i].trim());
          i += 1;
        }
      }

      // Check for paired multi-line ❌ item + ✅ continuation line(s)
      const isWrongFirst = item.text.indexOf('❌') !== -1 && item.text.indexOf('✅') === -1;
      const hasRightCont = continuations.some(function (c) { return c.indexOf('✅') !== -1; });

      if (isWrongFirst && hasRightCont) {
        let innerHtml = '<div class="md-mistake-wrong">' + formatInline(item.text) + '</div>';
        continuations.forEach(function (cont) {
          if (cont.indexOf('✅') !== -1) {
            innerHtml += '<div class="md-mistake-right">' + attachSpeakButtons(formatInline(cont)) + '</div>';
          } else if (cont.indexOf('❌') !== -1) {
            innerHtml += '<div class="md-mistake-wrong">' + formatInline(cont) + '</div>';
          } else {
            innerHtml += '<div class="md-mistake-note">' + formatInline(cont) + '</div>';
          }
        });
        if (nestedBlocks.length) innerHtml += nestedBlocks.join('');
        items.push('<li class="md-mistake-pair">' + innerHtml + '</li>');
      } else {
        const dec = decorateMistakeLine(item.text, true);
        const cls = dec.className ? ' class="' + dec.className + '"' : '';
        let innerHtml = dec.html;
        continuations.forEach(function (cont) {
          const cDec = decorateMistakeLine(cont, dec.className !== 'md-mistake-wrong');
          innerHtml += '<br>' + cDec.html;
        });
        if (nestedBlocks.length) innerHtml += nestedBlocks.join('');
        items.push('<li' + cls + '>' + innerHtml + '</li>');
      }
    }

    const tag = ordered ? 'ol' : 'ul';
    const startAttr = (ordered && startNum > 1) ? ' start="' + startNum + '"' : '';
    return {
      html: '<' + tag + startAttr + '>' + items.join('') + '</' + tag + '>',
      nextIndex: i
    };
  }

  function render(markdown) {
    if (!markdown) return '';
    const lines = String(markdown).replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    const usedHeadingIds = Object.create(null);
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      // Blank line
      if (!trimmed) {
        i += 1;
        continue;
      }

      // Fenced code block
      if (trimmed.startsWith('```')) {
        const lang = trimmed.slice(3).trim().replace(/[^a-zA-Z0-9_-]/g, '');
        const codeLines = [];
        i += 1;
        while (i < lines.length && !lines[i].trim().startsWith('```')) {
          codeLines.push(lines[i]);
          i += 1;
        }
        if (i < lines.length) i += 1;
        const classAttr = lang ? ' class="lang-' + escapeHtml(lang) + '"' : '';
        out.push('<pre><code' + classAttr + '>' + escapeHtml(codeLines.join('\n')) + '</code></pre>');
        continue;
      }

      // Headings (# to ####); add deterministic id="sec-<slug>" to H2 and H3
      const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        const content = headingMatch[2].replace(/\s+#+\s*$/, '');
        let idAttr = '';
        if (level === 2 || level === 3) {
          idAttr = ' id="' + escapeHtml(makeSlug(content, usedHeadingIds)) + '"';
        }
        out.push('<h' + level + idAttr + '>' + formatInline(content) + '</h' + level + '>');
        i += 1;
        continue;
      }

      // Horizontal rule
      if (/^(\*{3,}|-{3,}|_{3,})$/.test(trimmed)) {
        out.push('<hr>');
        i += 1;
        continue;
      }

      // Table
      if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
        const headers = splitTableRow(trimmed);
        const alignments = getTableAlignments(lines[i + 1]);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
          rows.push(splitTableRow(lines[i]));
          i += 1;
        }
        let tableHtml = '<div class="md-table-wrap"><table><thead><tr>';
        headers.forEach(function (h, colIdx) {
          const align = alignments[colIdx] || 'left';
          tableHtml += '<th style="text-align:' + align + '">' + formatInline(h) + '</th>';
        });
        tableHtml += '</tr></thead><tbody>';
        rows.forEach(function (row) {
          tableHtml += '<tr>';
          for (let colIdx = 0; colIdx < headers.length; colIdx += 1) {
            const cell = row[colIdx] !== undefined ? row[colIdx] : '';
            const align = alignments[colIdx] || 'left';
            tableHtml += '<td style="text-align:' + align + '">' + formatInline(cell) + '</td>';
          }
          tableHtml += '</tr>';
        });
        tableHtml += '</tbody></table></div>';
        out.push(tableHtml);
        continue;
      }

      // Blockquote
      if (/^>\s?/.test(trimmed)) {
        const quoteLines = [];
        while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
          quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
          i += 1;
        }
        const innerBlocks = quoteLines.join('\n').split(/\n\s*\n/).map(function (chunk) {
          const formattedLines = chunk.split('\n').map(formatInline).join('<br>');
          return '<p>' + formattedLines + '</p>';
        });
        out.push('<blockquote>' + innerBlocks.join('') + '</blockquote>');
        continue;
      }

      // Unordered or Ordered list (supports nested sub-lists & multi-line mistake pairs)
      if (matchListItem(line)) {
        const listRes = parseList(lines, i);
        out.push(listRes.html);
        i = listRes.nextIndex;
        continue;
      }

      // Paragraph (accumulate lines until blank line or next block construct)
      const paraLines = [];
      while (i < lines.length && lines[i].trim() && !isBlockStart(lines, i)) {
        paraLines.push(lines[i].trim());
        i += 1;
      }
      if (paraLines.length === 0) {
        paraLines.push(trimmed);
        i += 1;
      }

      const hasAnyMarker = paraLines.some(function (l) {
        return l.indexOf('❌') !== -1 || l.indexOf('✅') !== -1;
      });

      if (hasAnyMarker && paraLines.length > 1) {
        paraLines.forEach(function (pl) {
          const dec = decorateMistakeLine(pl, false);
          const cls = dec.className ? ' class="' + dec.className + '"' : '';
          out.push('<p' + cls + '>' + dec.html + '</p>');
        });
      } else {
        const joined = paraLines.join(' ');
        const dec = decorateMistakeLine(joined, false);
        const cls = dec.className ? ' class="' + dec.className + '"' : '';
        out.push('<p' + cls + '>' + dec.html + '</p>');
      }
    }

    return '<div class="md-content">' + out.join('\n') + '</div>';
  }

  global.MarkdownParser = {
    escapeHtml: escapeHtml,
    render: render,
    extractHeadings: extractHeadings
  };
})(window);
