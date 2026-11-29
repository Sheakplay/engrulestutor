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

  let activeGroup = 'all';
  let searchQuery = '';
  let initialized = false;

  function escapeHtml(str) {
    return global.MarkdownParser ? global.MarkdownParser.escapeHtml(str) : String(str);
  }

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
      countLabel.textContent = filtered.length + ' of ' + VERBS.length + ' verbs — click speaker to listen';
    }

    if (!filtered.length) {
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; padding: 28px; color: var(--text-muted);">No matching irregular verbs found.</td></tr>';
      return;
    }

    const html = filtered.map(function (v) {
      const speakPhrase = v.v1 + ', ' + v.v2.split('/')[0].trim() + ', ' + v.v3.split('/')[0].trim();
      return (
        '<tr>' +
          '<td class="verb-form">' + escapeHtml(v.v1) + '</td>' +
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

  function syncAccentLabels() {
    const label = global.SpeechManager ? global.SpeechManager.getAccentLabel() : 'US';
    const modalLabel = document.getElementById('verbs-accent-label');
    const mainLabel = document.getElementById('accent-toggle-label');
    if (modalLabel) modalLabel.textContent = label;
    if (mainLabel) mainLabel.textContent = label;
  }

  function open() {
    init();
    const modal = document.getElementById('irregular-verbs-modal');
    if (!modal) return;
    modal.hidden = false;
    syncAccentLabels();
    renderTable();
    const input = document.getElementById('verbs-search-input');
    if (input) {
      setTimeout(function () { input.focus(); }, 30);
    }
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

    if (closeBtn) {
      closeBtn.addEventListener('click', close);
    }

    if (modal) {
      modal.addEventListener('click', function (e) {
        if (e.target === modal) close();
      });
    }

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
  }

  global.IrregularVerbs = {
    VERBS: VERBS,
    init: init,
    open: open,
    close: close,
    isOpen: isOpen
  };
})(window);
