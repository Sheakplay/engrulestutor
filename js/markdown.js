/**
 * js/markdown.js
 * Zero-dependency, XSS-safe Markdown parser tailored for English Grammar Academy rules.
 * Supports: headings (#..####), fenced code blocks, tables, blockquotes, lists,
 * horizontal rules, inline code/bold/italic/strike/links, and automatic ❌ / ✅ styling.
 */
(function (global) {
  'use strict';

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function sanitizeUrl(url) {
    const trimmed = url.trim();
    if (/^(https?:\/\/|#|\/|\.\.?\/)/i.test(trimmed)) {
      return trimmed.replace(/"/g, '%22');
    }
    return '#';
  }

  function formatInline(rawText) {
    // Preserve inline code spans before applying emphasis/links
    const codeTokens = [];
    let text = escapeHtml(rawText);

    text = text.replace(/`([^`]+)`/g, function (_, code) {
      const idx = codeTokens.length;
      codeTokens.push('<code>' + code + '</code>');
      return '\u0000CODE' + idx + '\u0000';
    });

    // Safe links [label](url)
    text = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, function (_, label, url) {
      const safe = sanitizeUrl(url);
      const isExt = /^https?:\/\//i.test(safe);
      const targetAttr = isExt ? ' target="_blank" rel="noopener noreferrer"' : '';
      return '<a href="' + safe + '"' + targetAttr + '>' + label + '</a>';
    });

    // Bold + Italic (***text***)
    text = text.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');

    // Bold (**text** or __text__) — allows nested single *italic* inside
    text = text.replace(/\*\*((?:(?!\*\*).)+?)\*\*/g, '<strong>$1</strong>');
    text = text.replace(/__((?:(?!__).)+?)__/g, '<strong>$1</strong>');

    // Strikethrough (~~text~~)
    text = text.replace(/~~([^~]+)~~/g, '<del>$1</del>');

    // Italic (*text* or _text_) — allows nested <strong> tags inside, avoids breaking underscores inside words
    text = text.replace(/(^|[\s(>])\*((?:(?!\*).)+?)\*(?=[\s.,;:!?)<]|$)/g, '$1<em>$2</em>');
    text = text.replace(/(^|[\s(>])_([^_\n]+)_(?=[\s.,;:!?)<]|$)/g, '$1<em>$2</em>');

    // Restore inline code spans
    text = text.replace(/\u0000CODE(\d+)\u0000/g, function (_, idx) {
      return codeTokens[Number(idx)] || '';
    });

    return text;
  }

  /**
   * Detect ❌ / ✅ mistake markers on a line and return CSS class + enhanced HTML.
   */
  function decorateMistakeLine(rawLine) {
    const hasWrong = rawLine.indexOf('❌') !== -1;
    const hasRight = rawLine.indexOf('✅') !== -1;

    if (hasWrong && hasRight) {
      // Paired line like: ❌ I am go -> ✅ I go
      let html = formatInline(rawLine);
      html = html.replace(/(❌[^✅→\n]*)/g, '<span class="md-bad">$1</span>');
      html = html.replace(/(✅[^\n]*)/g, '<span class="md-good">$1</span>');
      return { className: 'md-mistake-pair', html: html };
    }
    if (hasWrong) {
      return { className: 'md-mistake-wrong', html: formatInline(rawLine) };
    }
    if (hasRight) {
      return { className: 'md-mistake-right', html: formatInline(rawLine) };
    }
    return { className: '', html: formatInline(rawLine) };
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

  function render(markdown) {
    if (!markdown) return '';
    const lines = String(markdown).replace(/\r\n?/g, '\n').split('\n');
    const out = [];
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
        if (i < lines.length) i += 1; // consume closing ```
        const classAttr = lang ? ' class="lang-' + escapeHtml(lang) + '"' : '';
        out.push('<pre><code' + classAttr + '>' + escapeHtml(codeLines.join('\n')) + '</code></pre>');
        continue;
      }

      // Headings (# to ####)
      const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        const content = headingMatch[2].replace(/\s+#+\s*$/, '');
        out.push('<h' + level + '>' + formatInline(content) + '</h' + level + '>');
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
        // Render inner paragraphs cleanly
        const innerBlocks = quoteLines.join('\n').split(/\n\s*\n/).map(function (chunk) {
          const formattedLines = chunk.split('\n').map(formatInline).join('<br>');
          return '<p>' + formattedLines + '</p>';
        });
        out.push('<blockquote>' + innerBlocks.join('') + '</blockquote>');
        continue;
      }

      // Unordered list
      if (/^[-*+]\s+/.test(trimmed)) {
        const items = [];
        while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
          const itemText = lines[i].trim().replace(/^[-*+]\s+/, '');
          const dec = decorateMistakeLine(itemText);
          const cls = dec.className ? ' class="' + dec.className + '"' : '';
          items.push('<li' + cls + '>' + dec.html + '</li>');
          i += 1;
        }
        out.push('<ul>' + items.join('') + '</ul>');
        continue;
      }

      // Ordered list (preserve explicit start number when separated by nested sub-lists)
      if (/^\d+\.\s+/.test(trimmed)) {
        const startNum = parseInt(trimmed.match(/^(\d+)\./)[1], 10);
        const items = [];
        while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
          const itemText = lines[i].trim().replace(/^\d+\.\s+/, '');
          const dec = decorateMistakeLine(itemText);
          const cls = dec.className ? ' class="' + dec.className + '"' : '';
          items.push('<li' + cls + '>' + dec.html + '</li>');
          i += 1;
        }
        const startAttr = startNum > 1 ? ' start="' + startNum + '"' : '';
        out.push('<ol' + startAttr + '>' + items.join('') + '</ol>');
        continue;
      }

      // Paragraph (accumulate lines until blank line or next block construct)
      const paraLines = [];
      while (i < lines.length && lines[i].trim() && !isBlockStart(lines, i)) {
        paraLines.push(lines[i].trim());
        i += 1;
      }
      if (paraLines.length === 0) {
        // Fallback safety to avoid infinite loop on edge-case lines
        paraLines.push(trimmed);
        i += 1;
      }

      // If every line in paragraph has ❌ or ✅, render each line as its own styled block
      const hasAnyMarker = paraLines.some(function (l) {
        return l.indexOf('❌') !== -1 || l.indexOf('✅') !== -1;
      });

      if (hasAnyMarker && paraLines.length > 1) {
        paraLines.forEach(function (pl) {
          const dec = decorateMistakeLine(pl);
          const cls = dec.className ? ' class="' + dec.className + '"' : '';
          out.push('<p' + cls + '>' + dec.html + '</p>');
        });
      } else {
        const joined = paraLines.join(' ');
        const dec = decorateMistakeLine(joined);
        const cls = dec.className ? ' class="' + dec.className + '"' : '';
        out.push('<p' + cls + '>' + dec.html + '</p>');
      }
    }

    return '<div class="md-content">' + out.join('\n') + '</div>';
  }

  global.MarkdownParser = {
    escapeHtml: escapeHtml,
    render: render
  };
})(window);
