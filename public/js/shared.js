(function (global) {
  'use strict';

  const LETTERS = ['B', 'I', 'N', 'G', 'O'];
  const HTML_ESCAPES = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  };

  const THEME_KEY = 'balintonBingo.theme';
  const root = global.document.documentElement;
  const themeQuery =
    typeof global.matchMedia === 'function'
      ? global.matchMedia('(prefers-color-scheme: dark)')
      : null;

  function readStoredTheme() {
    try {
      const value = global.localStorage.getItem(THEME_KEY);
      return value === 'dark' || value === 'light' ? value : null;
    } catch (error) {
      return null;
    }
  }

  function systemTheme() {
    return themeQuery && themeQuery.matches ? 'dark' : 'light';
  }

  function currentTheme() {
    return root.dataset.theme === 'dark' ? 'dark' : 'light';
  }

  function applyTheme(theme) {
    root.dataset.theme = theme;
    const meta = global.document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#0f1726' : '#f5efe2');
    global.document.querySelectorAll('[data-theme-toggle]').forEach((button) => {
      const isDark = theme === 'dark';
      button.setAttribute('aria-pressed', String(isDark));
      button.setAttribute('aria-label', isDark ? 'Switch to light mode' : 'Switch to dark mode');
      button.title = isDark ? 'Switch to light mode' : 'Switch to dark mode';
    });
  }

  function setTheme(theme) {
    applyTheme(theme);
    try {
      global.localStorage.setItem(THEME_KEY, theme);
    } catch (error) {
      // The theme still works when storage is blocked.
    }
  }

  function toggleTheme() {
    setTheme(currentTheme() === 'dark' ? 'light' : 'dark');
  }

  applyTheme(readStoredTheme() || systemTheme());

  function wireThemeToggles() {
    applyTheme(currentTheme());
    global.document.querySelectorAll('[data-theme-toggle]').forEach((button) => {
      if (button.dataset.themeBound) return;
      button.dataset.themeBound = '1';
      button.addEventListener('click', toggleTheme);
    });
  }

  if (global.document.readyState === 'loading') {
    global.document.addEventListener('DOMContentLoaded', wireThemeToggles);
  } else {
    wireThemeToggles();
  }

  if (themeQuery) {
    const onSystemThemeChange = (event) => {
      if (!readStoredTheme()) applyTheme(event.matches ? 'dark' : 'light');
    };
    if (typeof themeQuery.addEventListener === 'function') {
      themeQuery.addEventListener('change', onSystemThemeChange);
    } else if (typeof themeQuery.addListener === 'function') {
      themeQuery.addListener(onSystemThemeChange);
    }
  }

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (character) => HTML_ESCAPES[character]);
  }

  function pluralize(count, singular, plural) {
    const word = count === 1 ? singular : plural || `${singular}s`;
    return `${count} ${word}`;
  }

  function letterTileCounts(pattern) {
    const counts = Object.fromEntries(LETTERS.map((letter) => [letter, 0]));
    (pattern || []).forEach((filled, index) => {
      if (filled) counts[LETTERS[index % LETTERS.length]] += 1;
    });
    return counts;
  }

  function patternBoardHtml(pattern, options = {}) {
    const cells = pattern || [];
    const interactive = Boolean(options.interactive);
    const disabled = Boolean(options.disabled);
    const showCoords = Boolean(options.showCoords);
    const label = options.label || 'Bingo pattern';
    const extraClass = options.className ? ` ${options.className}` : '';

    let html = `<div class="pattern-board${extraClass}" role="${interactive ? 'group' : 'img'}" aria-label="${escapeHtml(label)}">`;
    html += '<div class="pattern-grid-letters" aria-hidden="true">';
    html += LETTERS.map((letter) => `<span class="grid-letter letter-${letter}">${letter}</span>`).join('');
    html += '</div><div class="pattern-grid">';

    for (let row = 0; row < 5; row += 1) {
      for (let col = 0; col < 5; col += 1) {
        const index = row * 5 + col;
        const on = Boolean(cells[index]);
        const letter = LETTERS[col];
        const aria = `${letter} column, row ${row + 1}${on ? ', in pattern' : ', not in pattern'}`;
        const classes = `tile letter-${letter} ${on ? 'on' : 'off'}`;
        const inner = showCoords
          ? `<span class="tile-coord" aria-hidden="true">${letter}${row + 1}</span>`
          : '';

        if (interactive) {
          html += `<button type="button" class="${classes}" data-index="${index}" aria-pressed="${on}" aria-label="${aria}"${disabled ? ' disabled' : ''}>${inner}</button>`;
        } else {
          html += `<div class="${classes}" aria-hidden="true">${inner}</div>`;
        }
      }
    }

    html += '</div></div>';
    return html;
  }

  function ballHtml(letter, number, extraClass = '') {
    const classes = `bingo-ball ball-${letter}${extraClass ? ` ${extraClass}` : ''}`;
    return `<div class="${classes}" role="img" aria-label="Ball ${letter} ${number}"><span class="ball-letter" aria-hidden="true">${letter}</span><span class="ball-number" aria-hidden="true">${number}</span></div>`;
  }

  function waitingBallHtml(extraClass = '') {
    const classes = `bingo-ball ball-waiting${extraClass ? ` ${extraClass}` : ''}`;
    return `<div class="${classes}" aria-hidden="true"><span class="ball-letter">?</span><span class="ball-number">••</span></div>`;
  }

  function calledGridHtml(rolls) {
    const called = new Set((rolls || []).map((roll) => `${roll.letter}-${roll.number}`));
    const ranges = {
      B: [1, 15],
      I: [16, 30],
      N: [31, 45],
      G: [46, 60],
      O: [61, 75],
    };

    const columns = LETTERS.map((letter) => {
      const [min, max] = ranges[letter];
      const cells = [];
      for (let number = min; number <= max; number += 1) {
        const on = called.has(`${letter}-${number}`);
        cells.push(
          `<span class="call-cell${on ? ' is-called' : ''}" aria-label="${letter} ${number}${on ? ' called' : ''}">${number}</span>`,
        );
      }
      return `<div class="call-col letter-${letter}">
          <span class="call-col-letter" aria-hidden="true">${letter}</span>
          <div class="call-cells">${cells.join('')}</div>
        </div>`;
    }).join('');

    return `<div class="call-board" role="group" aria-label="Bingo called numbers">${columns}</div>`;
  }

  function calledListHtml(rolls, emptyText) {
    if (!rolls || !rolls.length) {
      return `<p class="empty-note">${escapeHtml(emptyText || 'No balls called yet.')}</p>`;
    }
    return rolls
      .slice()
      .reverse()
      .map(
        (roll) =>
          `<span class="called-chip ball-${roll.letter}"><span class="chip-letter">${roll.letter}</span><span class="chip-number">${roll.number}</span></span>`,
      )
      .join('');
  }

  function countdownHtml(label) {
    return `<div class="next-ball" data-countdown><div class="next-row"><span data-countdown-label>${escapeHtml(label)}</span></div><div class="progress" aria-hidden="true"><span class="progress-fill" data-countdown-bar></span></div></div>`;
  }

  function updateCountdownDom(root, deadlinePerf, intervalMs, labels = {}) {
    if (!root || deadlinePerf === null || deadlinePerf === undefined) return;
    const label = root.querySelector('[data-countdown-label]');
    const bar = root.querySelector('[data-countdown-bar]');
    if (!label || !bar) return;

    const interval = Number(intervalMs) > 0 ? Number(intervalMs) : 5000;
    const remaining = Math.max(0, deadlinePerf - performance.now());
    const prefix = labels.prefix || 'Next ball in';
    const rolling = labels.rolling || 'Rolling…';

    label.textContent = remaining <= 30 ? rolling : `${prefix} ${Math.ceil(remaining / 1000)}s`;
    const percent = Math.max(0, Math.min(100, (remaining / interval) * 100));
    bar.style.width = `${percent}%`;
  }

  let ballPopupTimer = null;
  let ballPopupHideTimer = null;

  function showBallPopup(letter, number, duration = 2500) {
    const popup = global.document.getElementById('ballPopup');
    if (!popup) return;

    popup.innerHTML = `<div class="ball-popup-card letter-${escapeHtml(letter)}" aria-label="${escapeHtml(letter)}-${escapeHtml(number)}">
        <span class="ball-popup-letter" aria-hidden="true">${escapeHtml(letter)}</span>
        <span class="ball-popup-number" aria-hidden="true">${escapeHtml(number)}</span>
      </div>`;
    popup.hidden = false;
    popup.classList.remove('is-visible');
    void popup.offsetWidth;
    popup.classList.add('is-visible');

    clearTimeout(ballPopupTimer);
    clearTimeout(ballPopupHideTimer);
    ballPopupTimer = setTimeout(() => {
      popup.classList.remove('is-visible');
      ballPopupHideTimer = setTimeout(() => {
        if (!popup.classList.contains('is-visible')) popup.hidden = true;
      }, 200);
    }, duration);
  }

  function showToast(message, tone = 'info') {
    let stack = document.getElementById('toastStack');
    if (!stack) {
      stack = document.createElement('div');
      stack.id = 'toastStack';
      stack.className = 'toast-stack';
      stack.setAttribute('aria-live', 'polite');
      document.body.appendChild(stack);
    }
    const toast = document.createElement('div');
    toast.className = `toast toast-${tone}`;
    toast.textContent = message;
    stack.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add('is-visible'));
    setTimeout(() => {
      toast.classList.remove('is-visible');
      setTimeout(() => toast.remove(), 250);
    }, 3400);
  }

  let audioContext = null;

  function getAudioContext() {
    const Ctor = global.AudioContext || global.webkitAudioContext;
    if (!Ctor) return null;
    if (!audioContext) {
      try {
        audioContext = new Ctor();
      } catch (error) {
        return null;
      }
    }
    return audioContext;
  }

  function unlockAudio() {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  }

  ['pointerdown', 'keydown', 'touchstart'].forEach((type) => {
    global.document.addEventListener(type, unlockAudio, { capture: true, passive: true });
  });

  function tone(ctx, options) {
    const start = ctx.currentTime + (options.delay || 0);
    const attack = options.attack || 0.008;
    const end = start + options.duration;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = options.type || 'sine';
    osc.frequency.setValueAtTime(options.freq, start);
    if (options.endFreq && options.endFreq !== options.freq) {
      osc.frequency.exponentialRampToValueAtTime(options.endFreq, end);
    }
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(options.gain || 0.18, start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    osc.connect(gain).connect(ctx.destination);
    osc.start(start);
    osc.stop(end + 0.02);
  }

  function playRollSound() {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    tone(ctx, { type: 'triangle', freq: 760, endFreq: 320, duration: 0.16, gain: 0.22 });
    tone(ctx, { type: 'sine', freq: 520, endFreq: 240, duration: 0.12, gain: 0.12, delay: 0.11 });
  }

  function playBingoSound() {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, index) => {
      tone(ctx, { type: 'triangle', freq, duration: 0.32, gain: 0.2, delay: index * 0.09 });
      tone(ctx, { type: 'sine', freq: freq * 2, duration: 0.22, gain: 0.06, delay: index * 0.09 });
    });
    tone(ctx, { type: 'sine', freq: 1046.5, endFreq: 1567.98, duration: 0.5, gain: 0.14, delay: 0.4 });
  }

  function winnerTitle(winners) {
    const list = (winners || []).filter((name) => typeof name === 'string' && name.trim() !== '');
    if (!list.length) return 'No winner';
    if (list.length === 1) return `${list[0]} wins!`;
    return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]} win!`;
  }

  function historyBarHtml(history, options = {}) {
    const entries = Array.isArray(history) ? history : [];
    if (!entries.length) return '';
    const items = entries
      .slice()
      .reverse()
      .map((entry) => {
        const winners = Array.isArray(entry.winners) ? entry.winners : [];
        const names = winners.length ? winners.map(escapeHtml).join(', ') : 'No winner';
        return `<button type="button" class="history-chip${winners.length ? '' : ' is-empty'}" data-history-no="${escapeHtml(entry.no)}" aria-label="Game ${escapeHtml(entry.no)}: ${names}. Show pattern and winners">
          <span class="history-no">Game ${escapeHtml(entry.no)}</span>
          <strong class="history-winner">${names}</strong>
          <span class="history-meta">${entry.rolls} ball${entry.rolls === 1 ? '' : 's'} called</span>
        </button>`;
      })
      .join('');
    return `<div class="history-box">
        <div class="history-head">
          <span class="label">Recent winners</span>
          <span class="count">${entries.length}</span>
        </div>
        <div class="history-track" tabindex="0" aria-label="Recent winners">${items}</div>
        ${options.clearable ? '<button type="button" class="btn btn-small btn-outline history-clear" id="clearHistoryBtn" aria-label="Clear recent winners">Clear</button>' : ''}
      </div>`;
  }

  let historyPopupBound = false;

  function closeHistoryPopup() {
    const popup = global.document.getElementById('historyPopup');
    if (!popup) return;
    popup.classList.remove('is-visible');
    popup.hidden = true;
  }

  function openHistoryPopup(entry) {
    if (!entry) return;
    const doc = global.document;
    let popup = doc.getElementById('historyPopup');
    if (!popup) {
      popup = doc.createElement('div');
      popup.id = 'historyPopup';
      popup.className = 'bingo-popup history-popup';
      popup.setAttribute('role', 'dialog');
      popup.setAttribute('aria-modal', 'true');
      popup.setAttribute('aria-label', 'Game result');
      popup.hidden = true;
      doc.body.appendChild(popup);
      popup.addEventListener('click', (event) => {
        if (event.target === popup || event.target.closest('[data-history-close]')) closeHistoryPopup();
      });
    }
    if (!historyPopupBound) {
      historyPopupBound = true;
      doc.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') closeHistoryPopup();
      });
    }

    const winners = Array.isArray(entry.winners) ? entry.winners : [];
    const names = winners.length ? winners.map(escapeHtml).join(', ') : 'No winner';
    const pattern = Array.isArray(entry.pattern) ? entry.pattern : [];
    popup.innerHTML = `<div class="bingo-popup-card history-popup-card" role="document">
        <button type="button" class="bingo-popup-close" data-history-close aria-label="Close">×</button>
        <p class="bingo-popup-top">Game ${escapeHtml(entry.no)}${entry.id ? ` · Session ${escapeHtml(entry.id)}` : ''}</p>
        <h2 class="bingo-popup-title bingo-popup-title-sm history-popup-title">${escapeHtml(winnerTitle(winners))}</h2>
        <div class="history-popup-body">
          <div class="history-popup-pattern">${patternBoardHtml(pattern, { label: `Pattern for game ${entry.no}` })}</div>
          <div class="history-popup-info">
            <p class="label">Winner${winners.length === 1 ? '' : 's'}</p>
            <strong class="history-popup-winner">${names}</strong>
            <p class="history-popup-meta">${entry.rolls} ball${entry.rolls === 1 ? '' : 's'} called</p>
          </div>
        </div>
        <div class="bingo-popup-actions history-popup-actions">
          <button type="button" class="btn btn-outline btn-block" data-history-close>Close</button>
        </div>
      </div>`;
    popup.hidden = false;
    popup.classList.remove('is-visible');
    void popup.offsetWidth;
    popup.classList.add('is-visible');
  }

  global.BingoUI = {
    LETTERS,
    ballHtml,
    calledGridHtml,
    calledListHtml,
    closeHistoryPopup,
    countdownHtml,
    escapeHtml,
    historyBarHtml,
    letterTileCounts,
    openHistoryPopup,
    patternBoardHtml,
    playBingoSound,
    playRollSound,
    pluralize,
    showBallPopup,
    showToast,
    updateCountdownDom,
    waitingBallHtml,
    winnerTitle,
    currentTheme,
    setTheme,
    toggleTheme,
  };
})(window);
