/**
 * js/speech.js
 * Clean Web Speech API wrapper for English Grammar Academy.
 * Supports US (en-US) and UK (en-GB) accents, 1× / 0.75× speech speed toggle,
 * monotonic token protection against async cancel/onerror races,
 * and graceful fallback when window.speechSynthesis is unavailable.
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

  global.SpeechManager = {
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
