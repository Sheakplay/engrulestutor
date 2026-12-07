/**
 * js/speech.js
 * Clean Web Speech API wrapper for English Grammar Academy.
 * Supports US (en-US) and UK (en-GB) accents, 1× / 0.75× speech speed toggle,
 * monotonic token protection against async cancel/onerror races,
 * and graceful fallback when window.speechSynthesis is unavailable.
 *
 * v9: Speech RECOGNITION (SpeechRecognition / webkitSpeechRecognition) for `speak` exercises:
 *   SpeechManager.isRecognitionSupported() -> bool (false after the user denied the mic this session)
 *   SpeechManager.startRecognition({ lang, onStart, onInterim(text), onFinal(alternatives[]),
 *                                    onError(code), onEnd }) -> { stop } | null
 *   SpeechManager.stopRecognition(), SpeechManager.isListening()
 *   Only one recognition session runs at a time; starting a new one aborts the old one,
 *   and callbacks of a superseded session are ignored (monotonic token).
 */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'ega_accent_v1';
  const RATE_STORAGE_KEY = 'ega_speech_rate_v1';

  let currentAccent = 'en-US';
  let currentRate = 1;
  let voicesCache = [];
  let activeButton = null;
  let speakToken = 0;

  try {
    const savedAccent = global.localStorage.getItem(STORAGE_KEY);
    if (savedAccent === 'en-US' || savedAccent === 'en-GB') {
      currentAccent = savedAccent;
    }
    const savedRate = parseFloat(global.localStorage.getItem(RATE_STORAGE_KEY));
    if (savedRate === 0.75 || savedRate === 1) {
      currentRate = savedRate;
    }
  } catch (_) {
    // Ignore storage errors in private browsing
  }

  function isSupported() {
    return typeof global.speechSynthesis !== 'undefined' && typeof global.SpeechSynthesisUtterance !== 'undefined';
  }

  function loadVoices() {
    if (!isSupported()) return [];
    voicesCache = global.speechSynthesis.getVoices() || [];
    return voicesCache;
  }

  if (isSupported()) {
    loadVoices();
    if (typeof global.speechSynthesis.onvoiceschanged !== 'undefined') {
      global.speechSynthesis.onvoiceschanged = loadVoices;
    }
  }

  function pickVoice(lang) {
    const voices = voicesCache.length ? voicesCache : loadVoices();
    if (!voices.length) return null;

    const exact = voices.filter(function (v) {
      return v.lang && v.lang.toLowerCase() === lang.toLowerCase();
    });

    // Prefer crisp natural voices when available
    const preferred = exact.find(function (v) {
      return /google|natural|samantha|daniel|serena|alex|aria|guy|libby|sonia/i.test(v.name);
    });
    if (preferred) return preferred;
    if (exact.length) return exact[0];

    // Fallback to any English voice
    const anyEn = voices.find(function (v) {
      return v.lang && v.lang.toLowerCase().startsWith('en');
    });
    return anyEn || null;
  }

  function clearActiveButton() {
    if (activeButton) {
      activeButton.classList.remove('speaking');
      activeButton = null;
    }
  }

  function stop() {
    speakToken += 1;
    if (isSupported()) {
      try {
        global.speechSynthesis.cancel();
      } catch (_) {
        // no-op
      }
    }
    clearActiveButton();
  }

  function speak(text, triggerButton, opts) {
    if (!text) return false;
    if (!isSupported()) return false;

    stop();

    const cleanText = String(text).replace(/\s+/g, ' ').trim();
    if (!cleanText) return false;

    speakToken += 1;
    const myToken = speakToken;

    const options = opts && typeof opts === 'object' ? opts : {};
    const lang = options.lang || currentAccent;
    const rate = (typeof options.rate === 'number' && options.rate > 0) ? options.rate : currentRate;

    const utter = new global.SpeechSynthesisUtterance(cleanText);
    utter.lang = lang;
    utter.rate = rate;
    utter.pitch = 1;

    const voice = pickVoice(lang);
    if (voice) {
      utter.voice = voice;
    }

    if (triggerButton) {
      activeButton = triggerButton;
      activeButton.classList.add('speaking');
    }

    utter.onend = function () {
      if (myToken === speakToken) {
        clearActiveButton();
      }
    };
    utter.onerror = function () {
      if (myToken === speakToken) {
        clearActiveButton();
      }
    };

    try {
      global.speechSynthesis.speak(utter);
      return true;
    } catch (_) {
      if (myToken === speakToken) {
        clearActiveButton();
      }
      return false;
    }
  }

  function getAccent() {
    return currentAccent;
  }

  function getAccentLabel() {
    return currentAccent === 'en-GB' ? 'UK' : 'US';
  }

  function toggleAccent() {
    currentAccent = currentAccent === 'en-US' ? 'en-GB' : 'en-US';
    try {
      global.localStorage.setItem(STORAGE_KEY, currentAccent);
    } catch (_) {
      // ignore
    }
    return currentAccent;
  }

  function getRate() {
    return currentRate;
  }

  function getRateLabel() {
    return currentRate === 0.75 ? '0.75×' : '1×';
  }

  function toggleRate() {
    currentRate = currentRate === 1 ? 0.75 : 1;
    try {
      global.localStorage.setItem(RATE_STORAGE_KEY, String(currentRate));
    } catch (_) {
      // ignore
    }
    return currentRate;
  }

  /* ------------------------------------------------------------------
     SPEECH RECOGNITION
     ------------------------------------------------------------------ */
  let recognition = null;
  let recogToken = 0;
  let recognitionDenied = false;

  function getRecognitionCtor() {
    return global.SpeechRecognition || global.webkitSpeechRecognition || null;
  }

  function isRecognitionSupported() {
    return Boolean(getRecognitionCtor()) && !recognitionDenied;
  }

  function isListening() {
    return Boolean(recognition);
  }

  function stopRecognition() {
    if (!recognition) return;
    const r = recognition;
    try {
      r.stop();
    } catch (_) {
      try { r.abort(); } catch (__) { /* no-op */ }
    }
  }

  function startRecognition(opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    const noop = function () {};
    const onStart = o.onStart || noop;
    const onInterim = o.onInterim || noop;
    const onFinal = o.onFinal || noop;
    const onError = o.onError || noop;
    const onEnd = o.onEnd || noop;

    const Ctor = getRecognitionCtor();
    if (!Ctor || recognitionDenied) {
      onError('unsupported');
      return null;
    }

    // Abort any previous session; its callbacks become stale
    if (recognition) {
      try { recognition.abort(); } catch (_) { /* no-op */ }
      recognition = null;
    }
    stop(); // never listen while TTS is talking

    recogToken += 1;
    const myToken = recogToken;
    let r;
    try {
      r = new Ctor();
    } catch (_) {
      onError('unsupported');
      return null;
    }
    r.lang = o.lang || 'en-US';
    r.interimResults = true;
    r.continuous = false;
    r.maxAlternatives = typeof o.maxAlternatives === 'number' ? o.maxAlternatives : 4;

    let finalSent = false;
    let ended = false;

    function finish() {
      if (ended) return;
      ended = true;
      if (recognition === r) recognition = null;
      if (myToken === recogToken) onEnd();
    }

    r.onstart = function () {
      if (myToken === recogToken) onStart();
    };
    r.onresult = function (event) {
      if (myToken !== recogToken) return;
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const res = event.results[i];
        if (res.isFinal) {
          const alts = [];
          for (let a = 0; a < res.length; a += 1) {
            const t = String((res[a] && res[a].transcript) || '').trim();
            if (t && alts.indexOf(t) === -1) alts.push(t);
          }
          if (alts.length) {
            finalSent = true;
            onFinal(alts);
          }
        } else if (res[0]) {
          interim += res[0].transcript;
        }
      }
      if (interim && !finalSent) onInterim(interim.trim());
    };
    r.onerror = function (event) {
      const code = (event && event.error) || 'error';
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        recognitionDenied = true;
      }
      if (myToken === recogToken && code !== 'aborted') onError(code);
    };
    r.onend = finish;

    recognition = r;
    try {
      r.start();
    } catch (_) {
      recognition = null;
      if (myToken === recogToken) {
        onError('start-failed');
        onEnd();
      }
      return null;
    }
    return { stop: stopRecognition };
  }

  global.SpeechManager = {
    isRecognitionSupported: isRecognitionSupported,
    startRecognition: startRecognition,
    stopRecognition: stopRecognition,
    isListening: isListening,
    isSupported: isSupported,
    speak: speak,
    stop: stop,
    getAccent: getAccent,
    getAccentLabel: getAccentLabel,
    toggleAccent: toggleAccent,
    getRate: getRate,
    getRateLabel: getRateLabel,
    toggleRate: toggleRate
  };
})(window);
